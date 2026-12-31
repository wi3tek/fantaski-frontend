<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { useFantasyPkConfig } from '@/composables/useFantasyPkConfig'
import AppIcon from '@/components/AppIcon.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import SkiLoader from '@/components/SkiLoader.vue'
import PkHillArena from '@/components/fantasyPk/PkHillArena.vue'
import PkPointsTab from '@/components/fantasyPk/PkPointsTab.vue'
import PkTransferMarketTab from '@/components/fantasyPk/PkTransferMarketTab.vue'
import PkLeaguesTab from '@/components/fantasyPk/PkLeaguesTab.vue'
import PkRulesTab from '@/components/fantasyPk/PkRulesTab.vue'
import {
  fmtPkPrice,
  roundPkMoney,
  type PkBonusKey,
  type PkClub,
  type PkGameweek,
  type PkHistoryEntry,
  type PkLastGwMeta,
  type PkLeaguesResponse,
  type PkMarketAthlete,
  type PkMyClubResponse,
  type PkStandingsResponse,
  type PkStartListMeta,
  type PkTransferMarketResponse,
  type PkUpcomingFixture,
} from '@/components/fantasyPk/types'

type PkTab = 'club' | 'points' | 'market' | 'leagues' | 'rules'

const auth = useAuth()
const { t, formatLocaleDate } = useI18n()
const { config, isEnabled, ensureFantasyPkConfig } = useFantasyPkConfig()

const activeTab = ref<PkTab>('club')
const isBootLoading = ref(true)
const isMarketLoading = ref(false)
const isLeaguesLoading = ref(false)
const isSaving = ref(false)
const globalError = ref('')
const saveSuccess = ref('')
const saveError = ref('')

const gameweeks = ref<PkGameweek[]>([])
const clubResp = ref<PkMyClubResponse | null>(null)
const marketAthletes = ref<PkMarketAthlete[]>([])
const marketSeasonCurrent = ref<string>('')
const marketSeasonPrev = ref<string>('')
const marketSeasonPrev2 = ref<string>('')
const marketLastGwMeta = ref<PkLastGwMeta | null>(null)
const marketUpcomingFixtures = ref<PkUpcomingFixture[]>([])
const startListMeta = ref<PkStartListMeta>({ found: false, source_label: '', count: 0 })
const standingsData = ref<PkStandingsResponse | null>(null)
const leaguesData = ref<PkLeaguesResponse | null>(null)

// Editable draft state
const draftName = ref('')
const draftStarters = ref<Array<number | null>>([null, null, null, null])
const draftBench = ref<Array<number | null>>([null, null, null, null])
const draftCaptain = ref<number | null>(null)
const draftBonus = ref<PkBonusKey | null>(null)

const replaceTarget = ref<{ zone: 'starter' | 'bench'; index: number } | null>(null)
const marketTabRef = ref<{ focusSearch?: () => void } | null>(null)

const isDesktop = ref(typeof window !== 'undefined' ? window.innerWidth >= 1024 : true)
let desktopMq: MediaQueryList | null = null
const updateDesktopMatch = (ev?: MediaQueryListEvent) => {
  isDesktop.value = ev ? ev.matches : Boolean(desktopMq?.matches)
}

watch(isDesktop, (desktop) => {
  if (desktop && activeTab.value === 'market') {
    activeTab.value = 'club'
  }
})

const effectiveTab = computed<PkTab>(() =>
  isDesktop.value && activeTab.value === 'market' ? 'club' : activeTab.value,
)

// Live countdown clock
const nowMs = ref(Date.now())
let clockTimer: ReturnType<typeof setInterval> | null = null

const maxPerCountry = computed(
  () => clubResp.value?.max_per_country ?? config.value.max_per_country ?? 3,
)
const freeTransfersLimit = computed(
  () => clubResp.value?.free_transfers_per_gw ?? config.value.free_transfers_per_gw ?? 2,
)
const freeTransfersBudget = computed(
  () => savedClub.value?.free_transfers_budget_this_gw ?? freeTransfersLimit.value,
)
const transferPenaltyPts = computed(
  () => clubResp.value?.transfer_penalty_pts ?? config.value.transfer_penalty_pts ?? 20,
)
const budgetStart = computed(() => config.value.budget_start ?? 4.0)
const bonusLimits = computed<Record<PkBonusKey, number>>(() => ({
  FULL_SQUAD: clubResp.value?.bonus_limits?.FULL_SQUAD ?? config.value.bonus_limits?.FULL_SQUAD ?? 4,
  CAPTAIN: clubResp.value?.bonus_limits?.CAPTAIN ?? config.value.bonus_limits?.CAPTAIN ?? 4,
  WILDCARD: clubResp.value?.bonus_limits?.WILDCARD ?? config.value.bonus_limits?.WILDCARD ?? 2,
}))

const hasClub = computed(() => Boolean(clubResp.value?.has_club && clubResp.value?.club))
const savedClub = computed<PkClub | null>(() => clubResp.value?.club ?? null)
const isRoundInProgress = computed(() => Boolean(clubResp.value?.is_locked))
const pricesPendingForLockedGw = computed(() => Boolean(clubResp.value?.prices_pending_for_locked_gw))
const canEditClub = computed(() => {
  if (typeof clubResp.value?.can_edit_club === 'boolean') return clubResp.value.can_edit_club
  return !clubResp.value?.is_locked
})
const isLocked = computed(() => !canEditClub.value)
const lockReason = computed(() => clubResp.value?.lock_reason || '')
const clubHistory = computed<PkHistoryEntry[]>(() => clubResp.value?.history || [])

const isWaitingNextGwDuringActiveRound = computed(
  () => isRoundInProgress.value && !isLocked.value && Boolean(clubResp.value?.next_gameweek),
)

const targetGameweek = computed<PkGameweek | null>(() => {
  if (isLocked.value && clubResp.value?.active_locked_gameweek) {
    return clubResp.value.active_locked_gameweek
  }
  return clubResp.value?.next_gameweek || clubResp.value?.active_locked_gameweek || gameweeks.value[0] || null
})

const athleteByCode = computed<Record<number, PkMarketAthlete>>(() => {
  const map: Record<number, PkMarketAthlete> = {}
  for (const a of marketAthletes.value) {
    map[a.fis_code] = a
  }
  if (savedClub.value) {
    for (const a of [...(savedClub.value.starters_details || []), ...(savedClub.value.bench_details || [])]) {
      if (!map[a.fis_code]) {
        map[a.fis_code] = a
      }
    }
  }
  return map
})

const draftStartersAthletes = computed<Array<PkMarketAthlete | null>>(() =>
  draftStarters.value.map((code) => (code != null ? athleteByCode.value[code] ?? null : null)),
)
const draftBenchAthletes = computed<Array<PkMarketAthlete | null>>(() =>
  draftBench.value.map((code) => (code != null ? athleteByCode.value[code] ?? null : null)),
)

const draftAllCodes = computed<number[]>(() =>
  [...draftStarters.value, ...draftBench.value].filter((c): c is number => c != null),
)

const countryCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = {}
  for (const code of draftAllCodes.value) {
    const ath = athleteByCode.value[code]
    if (!ath?.country_code) continue
    const cc = ath.country_code.toUpperCase()
    counts[cc] = (counts[cc] || 0) + 1
  }
  return counts
})

const availableFunds = computed<number>(() => {
  if (savedClub.value && !savedClub.value.unlimited_transfers) {
    return roundPkMoney(savedClub.value.bank_balance + savedClub.value.squad_value)
  }
  return roundPkMoney(budgetStart.value)
})

const draftSquadValue = computed<number>(() => {
  const sum = draftAllCodes.value.reduce((acc, code) => acc + Number(athleteByCode.value[code]?.price || 0), 0)
  return roundPkMoney(sum)
})

const draftBankRemaining = computed<number>(() => roundPkMoney(availableFunds.value - draftSquadValue.value))

const transfersUsedDraft = computed<number>(() => {
  if (!savedClub.value || savedClub.value.unlimited_transfers) return 0
  const baseline = new Set(savedClub.value.gw_start_squad || [...savedClub.value.starters, ...savedClub.value.bench])
  let used = 0
  for (const code of draftAllCodes.value) {
    if (!baseline.has(code)) used += 1
  }
  return used
})

const freeTransfersLeft = computed<number>(() => {
  if (!savedClub.value || savedClub.value.unlimited_transfers) return freeTransfersBudget.value
  if (draftBonus.value === 'WILDCARD') return freeTransfersBudget.value
  return Math.max(0, freeTransfersBudget.value - transfersUsedDraft.value)
})

const extraTransfersDraft = computed<number>(() => {
  if (!savedClub.value || savedClub.value.unlimited_transfers) return 0
  if (draftBonus.value === 'WILDCARD') return 0
  return Math.max(0, transfersUsedDraft.value - freeTransfersBudget.value)
})

const draftTransferPenalty = computed<number>(
  () => extraTransfersDraft.value * transferPenaltyPts.value,
)

const lastGameweekPoints = computed<number | null>(() => {
  if (clubHistory.value.length > 0) {
    return clubHistory.value[0]!.final_pts
  }
  return null
})

const countdownParts = computed(() => {
  if (isLocked.value && pricesPendingForLockedGw.value) {
    return { expired: true, lockedPrices: true, days: 0, hours: '00', minutes: '00', seconds: '00' }
  }
  const dl = clubResp.value?.next_gameweek?.deadline_utc
  if (!dl) return null
  const targetMs = Date.parse(dl)
  if (Number.isNaN(targetMs)) return null
  const diff = targetMs - nowMs.value
  if (diff <= 0) return { expired: true, lockedPrices: false, days: 0, hours: '00', minutes: '00', seconds: '00' }
  const totalSec = Math.floor(diff / 1000)
  const days = Math.floor(totalSec / 86400)
  const hours = String(Math.floor((totalSec % 86400) / 3600)).padStart(2, '0')
  const minutes = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const seconds = String(totalSec % 60).padStart(2, '0')
  return { expired: false, lockedPrices: false, days, hours, minutes, seconds }
})

const bonusesUsed = computed<Record<PkBonusKey, number>>(() => ({
  FULL_SQUAD: savedClub.value?.bonuses_used?.FULL_SQUAD ?? 0,
  CAPTAIN: savedClub.value?.bonuses_used?.CAPTAIN ?? 0,
  WILDCARD: savedClub.value?.bonuses_used?.WILDCARD ?? 0,
}))

const bonusesRemaining = computed<Record<PkBonusKey, number>>(() => ({
  FULL_SQUAD: savedClub.value?.bonuses_remaining?.FULL_SQUAD ?? bonusLimits.value.FULL_SQUAD,
  CAPTAIN: savedClub.value?.bonuses_remaining?.CAPTAIN ?? bonusLimits.value.CAPTAIN,
  WILDCARD: savedClub.value?.bonuses_remaining?.WILDCARD ?? bonusLimits.value.WILDCARD,
}))

const hasUnsavedChanges = computed<boolean>(() => {
  if (!savedClub.value) {
    return (
      draftAllCodes.value.length > 0 ||
      draftName.value.trim().length > 0 ||
      draftBonus.value !== null
    )
  }
  const sameName = draftName.value.trim() === savedClub.value.name
  const sameStarters = draftStarters.value.every((v, i) => v === savedClub.value!.starters[i])
  const sameBench = draftBench.value.every((v, i) => v === savedClub.value!.bench[i])
  const sameCap = draftCaptain.value === savedClub.value.captain_fis_code
  const sameBonus = draftBonus.value === (savedClub.value.active_bonus || null)
  return !(sameName && sameStarters && sameBench && sameCap && sameBonus)
})

const isDirty = computed<boolean>(() => hasUnsavedChanges.value)

const validationErrors = computed<string[]>(() => {
  const errs: string[] = []
  const trimmed = draftName.value.trim()
  if (trimmed.length < 3 || trimmed.length > 40) {
    errs.push(t('fantasyPk.valNameLen'))
  }
  if (draftAllCodes.value.length < 8) {
    errs.push(t('fantasyPk.valSquadCount', { count: draftAllCodes.value.length }))
  }
  for (const [country, count] of Object.entries(countryCounts.value)) {
    if (count > maxPerCountry.value) {
      errs.push(t('fantasyPk.errCountryLimit', { country, max: maxPerCountry.value }))
    }
  }
  if (draftBankRemaining.value < -1e-6) {
    errs.push(t('fantasyPk.valBudgetExceeded', { over: fmtPkPrice(Math.abs(draftBankRemaining.value)) }))
  }
  if (draftBonus.value && bonusesRemaining.value[draftBonus.value] <= 0) {
    errs.push(t('fantasyPk.valBonusExhausted'))
  }
  return errs
})

const canSave = computed(
  () => !isLocked.value && !isSaving.value && validationErrors.value.length === 0 && (hasUnsavedChanges.value || !hasClub.value),
)

const replacingTargetObj = computed(() => {
  if (!replaceTarget.value) return null
  const code =
    replaceTarget.value.zone === 'starter'
      ? draftStarters.value[replaceTarget.value.index]
      : draftBench.value[replaceTarget.value.index]
  return {
    zone: replaceTarget.value.zone,
    index: replaceTarget.value.index,
    currentAthlete: code != null ? athleteByCode.value[code] ?? null : null,
  }
})

const syncDraftFromClub = () => {
  const c = savedClub.value
  if (!c) {
    draftName.value = ''
    draftStarters.value = [null, null, null, null]
    draftBench.value = [null, null, null, null]
    draftCaptain.value = null
    draftBonus.value = null
    return
  }
  draftName.value = c.name
  draftStarters.value = [...c.starters.slice(0, 4), null, null, null, null].slice(0, 4)
  draftBench.value = [...c.bench.slice(0, 4), null, null, null, null].slice(0, 4)
  draftCaptain.value = c.captain_fis_code ?? c.starters[0] ?? null
  draftBonus.value = c.active_bonus || null
}

const loadMyClub = async () => {
  if (!auth.isAuthenticated.value) return
  try {
    clubResp.value = await api.get<PkMyClubResponse>('/fantasy-pk/my-club')
    syncDraftFromClub()
  } catch (e: any) {
    globalError.value = e?.message || t('fantasyPk.errorLoad')
  }
}

const loadGameweeks = async () => {
  try {
    const res = await api.get<{ gameweeks: PkGameweek[] }>('/fantasy-pk/gameweeks')
    gameweeks.value = res?.gameweeks || []
  } catch {
    gameweeks.value = []
  }
}

const loadMarket = async () => {
  isMarketLoading.value = true
  try {
    const res = await api.get<PkTransferMarketResponse>('/fantasy-pk/transfer-market')
    marketAthletes.value = res?.athletes || []
    marketSeasonCurrent.value = res?.season_current || ''
    marketSeasonPrev.value = res?.season_prev || ''
    marketSeasonPrev2.value = res?.season_prev2 || ''
    marketLastGwMeta.value = res?.last_gw_meta || null
    marketUpcomingFixtures.value = res?.upcoming_fixtures || []
    startListMeta.value = res?.start_list || { found: false, source_label: '', count: 0 }
  } catch (e: any) {
    globalError.value = e?.message || t('fantasyPk.errorLoad')
  } finally {
    isMarketLoading.value = false
  }
}

const loadStandingsAndLeagues = async () => {
  isLeaguesLoading.value = true
  try {
    const [stRes, lgRes] = await Promise.allSettled([
      api.get<PkStandingsResponse>('/fantasy-pk/standings'),
      auth.isAuthenticated.value
        ? api.get<PkLeaguesResponse>('/fantasy-pk/leagues')
        : Promise.resolve(null),
    ])
    if (stRes.status === 'fulfilled' && stRes.value) {
      standingsData.value = stRes.value
    }
    if (lgRes.status === 'fulfilled' && lgRes.value) {
      leaguesData.value = lgRes.value
    }
  } finally {
    isLeaguesLoading.value = false
  }
}

const handleSaveClub = async () => {
  if (!canSave.value) return
  saveError.value = ''
  saveSuccess.value = ''
  isSaving.value = true
  try {
    const starters = draftStarters.value.filter((x): x is number => x != null)
    const bench = draftBench.value.filter((x): x is number => x != null)
    const captain = draftCaptain.value && starters.includes(draftCaptain.value) ? draftCaptain.value : starters[0]
    const updated = await api.post<PkMyClubResponse>('/fantasy-pk/my-club', {
      name: draftName.value.trim(),
      starters,
      bench,
      captain_fis_code: captain,
      active_bonus: draftBonus.value,
      gameweek_id: clubResp.value?.next_gameweek?.id || undefined,
    })
    clubResp.value = updated
    syncDraftFromClub()
    saveSuccess.value = t('fantasyPk.saveSuccess')
    loadStandingsAndLeagues()
  } catch (e: any) {
    saveError.value = e?.message || t('fantasyPk.saveError')
  } finally {
    isSaving.value = false
  }
}

const handleResetDraft = () => {
  saveError.value = ''
  saveSuccess.value = ''
  replaceTarget.value = null
  syncDraftFromClub()
}

const handleRequestFillSlot = (payload: { zone: 'starter' | 'bench'; index: number }) => {
  replaceTarget.value = { zone: payload.zone, index: payload.index }
  if (!isDesktop.value) {
    activeTab.value = 'market'
  } else {
    marketTabRef.value?.focusSearch?.()
  }
}

const handlePickAthlete = (athlete: PkMarketAthlete) => {
  saveError.value = ''
  saveSuccess.value = ''
  if (replaceTarget.value) {
    const { zone, index } = replaceTarget.value
    if (zone === 'starter') {
      const prev = draftStarters.value[index]
      draftStarters.value[index] = athlete.fis_code
      if (draftCaptain.value === prev || draftCaptain.value === null) {
        draftCaptain.value = athlete.fis_code
      }
    } else {
      draftBench.value[index] = athlete.fis_code
    }
    replaceTarget.value = null
    if (!isDesktop.value) {
      activeTab.value = 'club'
    }
    return
  }

  const emptyStarterIdx = draftStarters.value.findIndex((c) => c === null)
  if (emptyStarterIdx !== -1) {
    draftStarters.value[emptyStarterIdx] = athlete.fis_code
    if (draftCaptain.value === null) draftCaptain.value = athlete.fis_code
    return
  }
  const emptyBenchIdx = draftBench.value.findIndex((c) => c === null)
  if (emptyBenchIdx !== -1) {
    draftBench.value[emptyBenchIdx] = athlete.fis_code
  }
}

const handleRemoveAthlete = (fisCode: number) => {
  if (isLocked.value) return
  saveError.value = ''
  saveSuccess.value = ''
  const sIdx = draftStarters.value.findIndex((c) => c === fisCode)
  if (sIdx !== -1) {
    handleRemoveSlot({ zone: 'starter', index: sIdx })
    return
  }
  const bIdx = draftBench.value.findIndex((c) => c === fisCode)
  if (bIdx !== -1) {
    handleRemoveSlot({ zone: 'bench', index: bIdx })
  }
}

const handleSetCaptain = (fisCode: number) => {
  draftCaptain.value = fisCode
}

const handleMoveBench = ({ index, direction }: { index: number; direction: -1 | 1 }) => {
  const target = index + direction
  if (target < 0 || target >= draftBench.value.length) return
  handleSwapBenchSlots({ fromIdx: index, toIdx: target })
}

const handleSwapBenchSlots = ({ fromIdx, toIdx }: { fromIdx: number; toIdx: number }) => {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= draftBench.value.length ||
    toIdx >= draftBench.value.length
  ) {
    return
  }
  const next = [...draftBench.value]
  const tmp = next[fromIdx] ?? null
  next[fromIdx] = next[toIdx] ?? null
  next[toIdx] = tmp
  draftBench.value = next
}

const handleSwapStarterSlots = ({ fromIdx, toIdx }: { fromIdx: number; toIdx: number }) => {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= draftStarters.value.length ||
    toIdx >= draftStarters.value.length
  ) {
    return
  }
  const next = [...draftStarters.value]
  const tmp = next[fromIdx] ?? null
  next[fromIdx] = next[toIdx] ?? null
  next[toIdx] = tmp
  draftStarters.value = next
}

const handleSwapStarterBench = ({ starterIdx, benchIdx }: { starterIdx: number; benchIdx: number }) => {
  const sCode = draftStarters.value[starterIdx] ?? null
  const bCode = draftBench.value[benchIdx] ?? null
  const nextS = [...draftStarters.value]
  const nextB = [...draftBench.value]
  nextS[starterIdx] = bCode
  nextB[benchIdx] = sCode
  draftStarters.value = nextS
  draftBench.value = nextB
  if (draftCaptain.value === sCode) {
    draftCaptain.value = bCode ?? nextS.find((x): x is number => x != null) ?? null
  }
}

const handleRemoveSlot = ({ zone, index }: { zone: 'starter' | 'bench'; index: number }) => {
  if (zone === 'starter') {
    const removed = draftStarters.value[index]
    draftStarters.value[index] = null
    if (draftCaptain.value === removed) {
      draftCaptain.value = draftStarters.value.find((x): x is number => x != null) ?? null
    }
  } else {
    draftBench.value[index] = null
  }
}

const toggleBonus = (key: PkBonusKey) => {
  if (isLocked.value) return
  if (bonusesRemaining.value[key] <= 0 && draftBonus.value !== key) return
  draftBonus.value = draftBonus.value === key ? null : key
}

const bonusCards = computed(() => [
  {
    key: 'FULL_SQUAD' as PkBonusKey,
    title: t('fantasyPk.bonusFullSquad'),
    desc: t('fantasyPk.bonusFullSquadDesc'),
    icon: 'users' as const,
  },
  {
    key: 'CAPTAIN' as PkBonusKey,
    title: t('fantasyPk.bonusCaptain'),
    desc: t('fantasyPk.bonusCaptainDesc'),
    icon: 'trophy' as const,
  },
  {
    key: 'WILDCARD' as PkBonusKey,
    title: t('fantasyPk.bonusWildcard'),
    desc: t('fantasyPk.bonusWildcardDesc'),
    icon: 'sparkles' as const,
  },
])

const getGameweekLabel = (gwId: string): string => {
  const found = gameweeks.value.find((g) => g.id === gwId)
  return found ? `${found.place} (${found.start_date})` : gwId
}

const switchTab = (tab: PkTab) => {
  activeTab.value = isDesktop.value && tab === 'market' ? 'club' : tab
  if (tab === 'leagues' && !standingsData.value) {
    loadStandingsAndLeagues()
  }
}

onMounted(async () => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    desktopMq = window.matchMedia('(min-width: 1024px)')
    isDesktop.value = desktopMq.matches
    desktopMq.addEventListener('change', updateDesktopMatch)
  }

  clockTimer = setInterval(() => {
    nowMs.value = Date.now()
  }, 1000)

  const cfg = await ensureFantasyPkConfig(true)
  if (!cfg.enabled) {
    isBootLoading.value = false
    return
  }

  await Promise.allSettled([loadGameweeks(), loadMyClub(), loadMarket(), loadStandingsAndLeagues()])
  isBootLoading.value = false
})

onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer)
  desktopMq?.removeEventListener('change', updateDesktopMatch)
})
</script>

<template>
  <section class="fantasy-pk-page">
    <div v-if="isBootLoading" class="pk-loading-box">
      <SkiLoader :label="t('fantasyPk.loading')" />
    </div>

    <!-- Calm disabled state if flag is false -->
    <div v-else-if="!isEnabled" class="pk-disabled-card">
      <div class="disabled-icon">
        <AppIcon name="mountain" :size="28" />
      </div>
      <h1>{{ t('fantasyPk.title') }}</h1>
      <p>{{ t('fantasyPk.disabledDesc') }}</p>
      <RouterLink to="/" class="disabled-back-btn">
        {{ t('fantasyPk.backHome') }}
      </RouterLink>
    </div>

    <template v-else>
      <div v-if="globalError" class="inline-alert alert-err">
        <AppIcon name="info" :size="16" />
        <span>{{ globalError }}</span>
      </div>

      <!-- DARK ALPINE TELEMETRY / FLOODLIGHTS HERO -->
      <header class="pk-hero">
        <div class="hero-top-row">
          <div class="hero-badges">
            <span class="hero-eyebrow">{{ t('fantasyPk.eyebrow') }}</span>
            <span class="hero-beta-pill">{{ t('nav.betaBadge') }}</span>
            <span v-if="isLocked" class="hero-lock-pill">
              <AppIcon name="clock" :size="11" />
              {{ t('fantasyPk.lockBadge') }}
            </span>
            <span v-else-if="isRoundInProgress" class="hero-progress-pill">
              <AppIcon name="clock" :size="11" />
              {{ t('fantasyPk.inProgressBadge') }}
            </span>
          </div>

          <div v-if="targetGameweek" class="hero-gw-chip">
            <CountryFlag v-if="targetGameweek.country" :code="targetGameweek.country" size="xs" />
            <span>{{ targetGameweek.place }}</span>
            <span class="gw-date">{{ formatLocaleDate(targetGameweek.start_date) }}</span>
          </div>
        </div>

        <div class="hero-main-row">
          <div class="hero-id">
            <h1>{{ savedClub?.name || draftName.trim() || t('fantasyPk.title') }}</h1>
            <p v-if="isLocked && lockReason" class="hero-lock-msg">{{ lockReason }}</p>
            <p v-else-if="isWaitingNextGwDuringActiveRound && clubResp?.next_gameweek" class="hero-sub">
              {{
                t('fantasyPk.waitingNextGwBannerTitle', {
                  nextPlace: clubResp.next_gameweek.place,
                  nextDate: formatLocaleDate(clubResp.next_gameweek.start_date),
                })
              }}
            </p>
            <p v-else class="hero-sub">{{ t('fantasyPk.heroSub') }}</p>
          </div>

          <div v-if="countdownParts" class="hero-countdown">
            <span class="cd-label">{{ t('fantasyPk.deadlineLabel') }}</span>
            <div v-if="!countdownParts.expired" class="cd-digits tabular-nums">
              <span v-if="countdownParts.days > 0"><strong>{{ countdownParts.days }}</strong>d</span>
              <span><strong>{{ countdownParts.hours }}</strong>h</span>
              <span><strong>{{ countdownParts.minutes }}</strong>m</span>
              <span><strong>{{ countdownParts.seconds }}</strong>s</span>
            </div>
            <div v-else class="cd-expired">
              {{ countdownParts.lockedPrices ? t('fantasyPk.deadlineLockedPrices') : t('fantasyPk.deadlinePassed') }}
            </div>
          </div>
        </div>

        <!-- KPI strip -->
        <div class="hero-kpi-grid">
          <div class="hero-kpi-card">
            <span class="hk-label">{{ t('fantasyPk.kpiBudget') }}</span>
            <strong class="hk-value tabular-nums">
              {{ fmtPkPrice(draftBankRemaining) }}
              <span class="hk-muted">/ {{ fmtPkPrice(availableFunds) }}</span>
            </strong>
          </div>

          <div class="hero-kpi-card">
            <span class="hk-label">{{ t('fantasyPk.kpiFreeTransfers') }}</span>
            <strong class="hk-value tabular-nums">
              <template v-if="!savedClub || savedClub.unlimited_transfers || draftBonus === 'WILDCARD'">
                ∞
              </template>
              <template v-else>
                {{ freeTransfersLeft }}<span class="hk-muted">/{{ freeTransfersBudget }}</span>
              </template>
            </strong>
          </div>

          <div class="hero-kpi-card">
            <span class="hk-label">{{ t('fantasyPk.kpiLastGwPts') }}</span>
            <strong class="hk-value tabular-nums">
              {{ lastGameweekPoints != null ? lastGameweekPoints : '–' }}
            </strong>
          </div>

          <div class="hero-kpi-card hk-accent">
            <span class="hk-label">{{ t('fantasyPk.kpiSeasonPts') }}</span>
            <strong class="hk-value tabular-nums">
              {{ savedClub?.total_points ?? 0 }}
            </strong>
          </div>
        </div>
      </header>

      <!-- LIGHT NAVIGATION TABS -->
      <nav class="pk-tabs" role="tablist" :aria-label="t('fantasyPk.title')">
        <button
          type="button"
          role="tab"
          :aria-selected="effectiveTab === 'club'"
          class="pk-tab-btn"
          :class="{ active: effectiveTab === 'club' }"
          @click="switchTab('club')"
        >
          <AppIcon name="mountain" :size="15" />
          <span>{{ t('fantasyPk.tabClub') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="effectiveTab === 'points'"
          class="pk-tab-btn"
          :class="{ active: effectiveTab === 'points' }"
          @click="switchTab('points')"
        >
          <AppIcon name="bar-chart" :size="15" />
          <span>{{ t('fantasyPk.tabPoints') }}</span>
        </button>
        <button
          v-if="!isDesktop"
          type="button"
          role="tab"
          :aria-selected="effectiveTab === 'market'"
          class="pk-tab-btn"
          :class="{ active: effectiveTab === 'market' }"
          @click="switchTab('market')"
        >
          <AppIcon name="users" :size="15" />
          <span>{{ t('fantasyPk.tabMarket') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="effectiveTab === 'leagues'"
          class="pk-tab-btn"
          :class="{ active: effectiveTab === 'leagues' }"
          @click="switchTab('leagues')"
        >
          <AppIcon name="trophy" :size="15" />
          <span>{{ t('fantasyPk.tabLeagues') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="effectiveTab === 'rules'"
          class="pk-tab-btn"
          :class="{ active: effectiveTab === 'rules' }"
          @click="switchTab('rules')"
        >
          <AppIcon name="info" :size="15" />
          <span>{{ t('fantasyPk.tabRules') }}</span>
        </button>
      </nav>

      <!-- WORKSPACE: FPL TWO-COLUMN ON DESKTOP (SQUAD LEFT + TRANSFERS RIGHT), TABBED ON MOBILE -->
      <div
        v-show="effectiveTab === 'club' || (!isDesktop && effectiveTab === 'market')"
        class="pk-fpl-workspace"
      >
        <!-- LEFT COLUMN: MY CLUB (ARENA 4+4 + BONUSES + HISTORY) -->
        <div v-show="effectiveTab === 'club'" class="tab-panel-stack pk-squad-column">
          <!-- New player onboarding banner (with ongoing round variant) -->
          <div
            v-if="!hasClub"
            class="starter-banner"
            :class="{ 'is-ongoing': isRoundInProgress && clubResp?.active_locked_gameweek && clubResp?.next_gameweek }"
          >
            <div class="sb-icon">
              <AppIcon :name="isRoundInProgress ? 'clock' : 'sparkles'" :size="18" />
            </div>
            <div class="sb-body">
              <template v-if="isRoundInProgress && clubResp?.active_locked_gameweek && clubResp?.next_gameweek">
                <strong>
                  {{
                    t('fantasyPk.ongoingCreateBannerTitle', {
                      activePlace: clubResp.active_locked_gameweek.place,
                    })
                  }}
                </strong>
                <p>
                  {{
                    t('fantasyPk.ongoingCreateBannerDesc', {
                      budget: fmtPkPrice(budgetStart),
                      nextPlace: clubResp.next_gameweek.place,
                      nextDate: formatLocaleDate(clubResp.next_gameweek.start_date),
                    })
                  }}
                </p>
              </template>
              <template v-else>
                <strong>{{ t('fantasyPk.starterBannerTitle') }}</strong>
                <p v-if="clubResp?.next_gameweek">
                  {{
                    t('fantasyPk.starterBannerDesc', {
                      place: clubResp.next_gameweek.place,
                      date: formatLocaleDate(clubResp.next_gameweek.start_date),
                      budget: fmtPkPrice(budgetStart),
                    })
                  }}
                </p>
                <p v-else>{{ t('fantasyPk.starterBannerNoGw') }}</p>
              </template>
            </div>
          </div>

          <!-- Existing club created after ongoing round deadline (waiting for next GW) -->
          <div
            v-else-if="isWaitingNextGwDuringActiveRound && clubResp?.active_locked_gameweek && clubResp?.next_gameweek"
            class="starter-banner is-ongoing"
          >
            <div class="sb-icon">
              <AppIcon name="clock" :size="18" />
            </div>
            <div class="sb-body">
              <strong>
                {{
                  t('fantasyPk.waitingNextGwBannerTitle', {
                    nextPlace: clubResp.next_gameweek.place,
                    nextDate: formatLocaleDate(clubResp.next_gameweek.start_date),
                  })
                }}
              </strong>
              <p>
                {{
                  t('fantasyPk.waitingNextGwBannerDesc', {
                    activePlace: clubResp.active_locked_gameweek.place,
                  })
                }}
              </p>
            </div>
          </div>

          <!-- Existing club locked until prices recalculated / round scored -->
          <div v-else-if="hasClub && isLocked" class="locked-prices-banner" role="status">
            <div class="lpb-icon">
              <AppIcon name="clock" :size="18" />
            </div>
            <div class="sb-body">
              <template v-if="pricesPendingForLockedGw && clubResp?.active_locked_gameweek">
                <strong>{{ t('fantasyPk.lockedPricesBannerTitle') }}</strong>
                <p>
                  {{
                    t('fantasyPk.lockedPricesBannerDesc', {
                      place: clubResp.active_locked_gameweek.place,
                    })
                  }}
                </p>
              </template>
              <template v-else>
                <strong>{{ t('fantasyPk.lockBadge') }}</strong>
                <p>{{ lockReason || t('fantasyPk.arenaLockedHint') }}</p>
              </template>
            </div>
          </div>

        <!-- Club save / validation bar -->
        <div v-if="!isLocked" class="club-editor-bar" :class="{ 'is-dirty': isDirty }">
          <div class="ceb-name-wrap">
            <label for="pk-club-name">{{ t('fantasyPk.clubNameLabel') }}</label>
            <input
              id="pk-club-name"
              v-model="draftName"
              type="text"
              maxlength="40"
              class="ceb-input"
              :placeholder="t('fantasyPk.clubNamePh')"
            />
          </div>

          <div class="ceb-status-pills">
            <span class="cs-pill tabular-nums" :class="{ ok: draftAllCodes.length === 8 }">
              {{ draftAllCodes.length }}/8
            </span>
            <span class="cs-pill tabular-nums" :class="{ ok: draftBankRemaining >= -1e-6, err: draftBankRemaining < -1e-6 }">
              {{ fmtPkPrice(draftBankRemaining) }} {{ t('fantasyPk.mlnUnit') }}
            </span>
            <span v-if="isDirty" class="cs-pill dirty">
              ● {{ t('fantasyPk.unsavedPill') }}
            </span>
            <span v-else-if="hasClub" class="cs-pill ok">
              ✓ {{ t('fantasyPk.savedPill') }}
            </span>
          </div>

          <div class="ceb-actions">
            <button
              v-if="isDirty"
              type="button"
              class="ceb-btn ceb-btn-ghost"
              :disabled="isSaving"
              @click="handleResetDraft"
            >
              {{ t('fantasyPk.resetBtn') }}
            </button>
            <button
              type="button"
              class="ceb-btn ceb-btn-primary"
              :disabled="!canSave"
              @click="handleSaveClub"
            >
              {{ isSaving ? t('fantasyPk.savingBtn') : hasClub ? t('fantasyPk.saveChangesBtn') : t('fantasyPk.createClubBtn') }}
            </button>
          </div>
        </div>

        <div v-if="!isLocked && isDirty && hasClub" class="unsaved-banner">
          <AppIcon name="clock" :size="16" />
          <span class="ub-text">{{ t('fantasyPk.unsavedBanner') }}</span>
          <button
            v-if="canSave"
            type="button"
            class="ub-save-btn"
            :disabled="isSaving"
            @click="handleSaveClub"
          >
            {{ isSaving ? t('fantasyPk.savingBtn') : t('fantasyPk.saveChangesBtn') }}
          </button>
        </div>

        <div
          v-if="!isLocked && hasClub && draftTransferPenalty > 0"
          class="transfer-penalty-banner"
          role="status"
        >
          <AppIcon name="info" :size="16" />
          <span>
            {{
              extraTransfersDraft === 1
                ? t('fantasyPk.extraTransferWarningSingle', { penalty: draftTransferPenalty })
                : t('fantasyPk.extraTransferWarningMulti', {
                    count: extraTransfersDraft,
                    penalty: draftTransferPenalty,
                    perTransfer: transferPenaltyPts,
                  })
            }}
          </span>
        </div>

        <div v-if="saveError" class="inline-alert alert-err">{{ saveError }}</div>
        <div v-if="saveSuccess" class="inline-alert alert-ok">{{ saveSuccess }}</div>

        <div v-if="!isLocked && (isDirty || !hasClub) && validationErrors.length > 0" class="validation-box">
          <ul>
            <li v-for="(err, idx) in validationErrors" :key="idx">{{ err }}</li>
          </ul>
        </div>

        <!-- Centered 4+4 Arena -->
        <section class="pk-surface-card">
          <div class="surface-head">
            <div>
              <h2>{{ t('fantasyPk.arenaSectionTitle') }}</h2>
              <p class="surface-sub">{{ t('fantasyPk.arenaSectionSub') }}</p>
            </div>
            <span v-if="startListMeta.found" class="sl-legend">
              <span class="sl-dot yes"></span> {{ t('fantasyPk.startListLegendYes') }}
              <span class="sl-dot no"></span> {{ t('fantasyPk.startListLegendNo') }}
            </span>
          </div>

          <PkHillArena
            :starters="draftStartersAthletes"
            :bench="draftBenchAthletes"
            :captain-fis-code="draftCaptain"
            :active-bonus="draftBonus"
            :is-locked="isLocked"
            :start-list-found="startListMeta.found"
            :club-title="savedClub?.name || draftName"
            :gw-place="targetGameweek?.place"
            @request-fill-slot="handleRequestFillSlot"
            @set-captain="handleSetCaptain"
            @move-bench="handleMoveBench"
            @swap-bench-slots="handleSwapBenchSlots"
            @swap-starter-slots="handleSwapStarterSlots"
            @swap-starter-bench="handleSwapStarterBench"
            @remove-slot="handleRemoveSlot"
          />
        </section>

        <!-- Bonuses panel -->
        <section class="pk-surface-card">
          <div class="surface-head">
            <div>
              <h2>{{ t('fantasyPk.bonusesTitle') }}</h2>
              <p class="surface-sub">
                {{ isLocked ? t('fantasyPk.bonusesLockedSub') : t('fantasyPk.bonusesSub') }}
              </p>
            </div>
            <span v-if="draftBonus" class="bonus-active-pill">
              {{
                draftBonus === 'FULL_SQUAD'
                  ? t('fantasyPk.bonusFullSquad')
                  : draftBonus === 'CAPTAIN'
                    ? t('fantasyPk.bonusCaptain')
                    : t('fantasyPk.bonusWildcard')
              }}
            </span>
          </div>

          <div class="bonuses-grid">
            <button
              v-for="b in bonusCards"
              :key="b.key"
              type="button"
              class="bonus-card"
              :class="{
                active: draftBonus === b.key,
                exhausted: bonusesRemaining[b.key] <= 0 && draftBonus !== b.key,
              }"
              :disabled="isLocked || (bonusesRemaining[b.key] <= 0 && draftBonus !== b.key)"
              @click="toggleBonus(b.key)"
            >
              <div class="bc-top">
                <span class="bc-icon">
                  <AppIcon :name="b.icon" :size="16" />
                </span>
                <span class="bc-uses tabular-nums">
                  {{ bonusesRemaining[b.key] }}/{{ bonusLimits[b.key] }}
                </span>
              </div>
              <strong class="bc-title">{{ b.title }}</strong>
              <span class="bc-desc">{{ b.desc }}</span>
              <span class="bc-state">
                {{
                  draftBonus === b.key
                    ? t('fantasyPk.bonusActiveState')
                    : bonusesRemaining[b.key] <= 0
                      ? t('fantasyPk.bonusUsedUpState')
                      : t('fantasyPk.bonusActivateBtn')
                }}
              </span>
            </button>
          </div>
        </section>

        <!-- Scored gameweek history -->
        <section v-if="clubHistory.length > 0" class="pk-surface-card">
          <div class="surface-head">
            <h2>{{ t('fantasyPk.historyTitle') }}</h2>
          </div>
          <div class="history-list">
            <div v-for="h in clubHistory" :key="h.gameweek_id" class="history-row">
              <div class="hr-left">
                <strong>{{ getGameweekLabel(h.gameweek_id) }}</strong>
                <span class="hr-meta">
                  {{ t('fantasyPk.historyStartersPts', { pts: h.raw_starters_pts }) }}
                  <template v-if="h.auto_subs?.length">
                    · {{ t('fantasyPk.historyAutoSubs', { count: h.auto_subs.length }) }}
                  </template>
                  <template v-if="h.transfer_penalty && h.transfer_penalty > 0">
                    · {{ t('fantasyPk.historyTransferPenalty', { penalty: h.transfer_penalty }) }}
                  </template>
                  <template v-if="h.bonus_applied">
                    · {{ h.bonus_applied }}
                  </template>
                </span>
              </div>
              <strong class="hr-pts tabular-nums">{{ h.final_pts }} {{ t('common.pts') }}</strong>
            </div>
          </div>
        </section>
        </div>

        <!-- RIGHT COLUMN ON DESKTOP / TAB 2 ON MOBILE: TRANSFERS -->
        <section
          v-show="isDesktop || effectiveTab === 'market'"
          class="pk-surface-card pk-market-column"
        >
          <div class="surface-head">
            <div>
              <h2>{{ t('fantasyPk.tabMarket') }}</h2>
              <p class="surface-sub">{{ t('fantasyPk.marketSub') }}</p>
            </div>
          </div>

          <PkTransferMarketTab
            ref="marketTabRef"
            :athletes="marketAthletes"
            :season-current="marketSeasonCurrent"
            :season-prev="marketSeasonPrev"
            :season-prev2="marketSeasonPrev2"
            :start-list="startListMeta"
            :upcoming-fixtures="marketUpcomingFixtures"
            :last-gw-meta="marketLastGwMeta"
            :current-squad-codes="draftAllCodes"
            :country-counts="countryCounts"
            :max-per-country="maxPerCountry"
            :available-funds="availableFunds"
            :current-squad-value="draftSquadValue"
            :is-locked="isLocked"
            :prices-pending="pricesPendingForLockedGw"
            :locked-place="clubResp?.active_locked_gameweek?.place"
            :replacing-target="replacingTargetObj"
            :is-loading="isMarketLoading"
            @pick-athlete="handlePickAthlete"
            @remove-athlete="handleRemoveAthlete"
            @clear-replace-target="replaceTarget = null"
          />
        </section>
      </div>

      <!-- TAB: PUNKTY KOLEJKI -->
      <div v-show="effectiveTab === 'points'">
        <PkPointsTab
          :club-id="savedClub?.id || null"
          :has-club="hasClub"
          :gameweeks="gameweeks"
          :is-active="effectiveTab === 'points'"
        />
      </div>

      <!-- TAB 3: LEAGUES & STANDINGS -->
      <div v-show="effectiveTab === 'leagues'">
        <PkLeaguesTab
          :standings="standingsData"
          :leagues-data="leaguesData"
          :current-user-id="auth.user.value?.id || ''"
          :has-club="hasClub"
          :next-gameweek="clubResp?.next_gameweek"
          :is-loading="isLeaguesLoading"
          @refresh="loadStandingsAndLeagues"
        />
      </div>

      <!-- TAB 4: RULES -->
      <div v-show="effectiveTab === 'rules'">
        <PkRulesTab :config="config" />
      </div>
    </template>
  </section>
</template>

<style scoped>
.fantasy-pk-page {
  width: 100%;
  max-width: 100%;
  margin: 0 auto;
  padding: 4px 0 36px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-sizing: border-box;
  overflow-x: clip;
}

.pk-loading-box {
  padding: 60px 16px;
  display: flex;
  justify-content: center;
}

.pk-disabled-card {
  max-width: 520px;
  margin: 24px auto;
  padding: 36px 24px;
  border-radius: 16px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  text-align: center;
  box-shadow: var(--shadow-sm);
}

.disabled-icon {
  width: 56px;
  height: 56px;
  margin: 0 auto 14px;
  border-radius: 14px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.pk-disabled-card h1 {
  margin: 0 0 8px;
  font-size: 1.3rem;
}

.pk-disabled-card p {
  margin: 0 0 20px;
  font-size: 0.9rem;
  color: var(--color-text-secondary);
}

.disabled-back-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 9px 18px;
  border-radius: 9px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.86rem;
  font-weight: 700;
}

/* HERO */
.pk-hero {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  border: 1px solid var(--color-hero-border);
  border-radius: 14px;
  padding: 16px 20px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hero-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.hero-badges {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.hero-eyebrow {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-hero-muted);
}

.hero-beta-pill {
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.22);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #bae6fd;
}

.hero-lock-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.64rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(244, 63, 94, 0.2);
  border: 1px solid rgba(244, 63, 94, 0.45);
  color: #fecdd3;
}

.hero-progress-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.64rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(14, 165, 233, 0.22);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #bae6fd;
}

.hero-gw-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--color-hero-border);
  font-size: 0.74rem;
  font-weight: 700;
  color: #e2e8f0;
}

.gw-date {
  color: var(--color-hero-muted);
  font-weight: 600;
}

.hero-main-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.hero-id {
  flex: 1 1 240px;
  min-width: 0;
}

.hero-id h1 {
  margin: 0;
  font-size: clamp(1.22rem, 2.5vw, 1.6rem);
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #ffffff;
}

.hero-sub {
  margin: 4px 0 0;
  font-size: 0.8rem;
  color: var(--color-hero-muted);
}

.hero-lock-msg {
  margin: 4px 0 0;
  font-size: 0.8rem;
  color: #fecdd3;
  font-weight: 600;
}

.hero-countdown {
  background: rgba(15, 23, 42, 0.52);
  border: 1px solid var(--color-hero-border);
  border-radius: 10px;
  padding: 7px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cd-label {
  font-size: 0.62rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-hero-muted);
  font-weight: 700;
}

.cd-digits {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 0.88rem;
  color: #38bdf8;
}

.cd-digits strong {
  color: #ffffff;
  font-size: 1.06rem;
  margin-right: 1px;
}

.cd-expired {
  font-size: 0.82rem;
  font-weight: 800;
  color: #fda4af;
}

.hero-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.hero-kpi-card {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--color-hero-border);
  border-radius: 10px;
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.hero-kpi-card.hk-accent {
  background: rgba(14, 165, 233, 0.16);
  border-color: rgba(56, 189, 248, 0.42);
}

.hk-label {
  font-size: 0.62rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-hero-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hk-value {
  font-size: clamp(1.04rem, 2vw, 1.3rem);
  font-weight: 800;
  color: #ffffff;
  line-height: 1.15;
}

.hk-muted {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-hero-muted);
}

/* TABS */
.pk-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px;
  border-radius: 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-sm);
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.pk-tab-btn {
  flex: 1 1 0;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.pk-tab-btn:hover {
  background: var(--color-surface-subtle);
  color: var(--color-text);
}

.pk-tab-btn.active {
  background: var(--color-primary);
  color: #ffffff;
}

.pk-fpl-workspace {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  max-width: 100%;
}

.tab-panel-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  max-width: 100%;
}

@media (min-width: 1024px) {
  .pk-fpl-workspace {
    display: grid;
    grid-template-columns: minmax(0, 1.03fr) minmax(0, 0.97fr);
    gap: 16px;
    align-items: start;
  }

  .pk-market-column {
    position: sticky;
    top: 72px;
  }
}

/* EDITOR BAR */
.starter-banner {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--color-primary-soft);
  border: 1px solid rgba(2, 132, 199, 0.32);
}

.starter-banner.is-ongoing {
  background: rgba(14, 165, 233, 0.11);
  border-color: rgba(14, 165, 233, 0.42);
}

.locked-prices-banner {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
}

.lpb-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--color-warning);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.sb-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--color-primary);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.sb-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sb-body strong {
  font-size: 0.9rem;
  font-weight: 800;
  color: var(--color-text);
}

.sb-body p {
  margin: 0;
  font-size: 0.82rem;
  line-height: 1.45;
  color: var(--color-text-secondary);
}

.club-editor-bar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-sm);
}

.club-editor-bar.is-dirty {
  border-color: rgba(245, 158, 11, 0.55);
}

.unsaved-banner {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: 0.82rem;
  font-weight: 700;
  flex-wrap: wrap;
}

.ub-text {
  flex: 1;
  min-width: 200px;
}

.ub-save-btn {
  padding: 5px 11px;
  border-radius: 7px;
  border: none;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
}

.ub-save-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.transfer-penalty-banner {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
  font-size: 0.82rem;
  font-weight: 700;
}

.ceb-name-wrap {
  flex: 1 1 200px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ceb-name-wrap label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.ceb-input {
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.88rem;
  font-weight: 700;
}

.ceb-status-pills {
  display: flex;
  align-items: center;
  gap: 6px;
}

.cs-pill {
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 800;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
}

.cs-pill.ok {
  background: rgba(34, 197, 94, 0.12);
  border-color: rgba(34, 197, 94, 0.35);
  color: #15803d;
}

.cs-pill.err {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

.cs-pill.dirty {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

:root[data-theme='dark'] .cs-pill.ok {
  color: #86efac;
}

.ceb-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ceb-btn {
  padding: 8px 14px;
  border-radius: 9px;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid transparent;
}

.ceb-btn-primary {
  background: var(--color-primary);
  color: #ffffff;
}

.ceb-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ceb-btn-ghost {
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border-color: var(--color-border-strong);
}

.inline-alert {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 0.84rem;
  font-weight: 600;
}

.alert-err {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

.alert-ok {
  background: rgba(34, 197, 94, 0.12);
  color: #15803d;
  border: 1px solid rgba(34, 197, 94, 0.35);
}

:root[data-theme='dark'] .alert-ok {
  color: #86efac;
}

.validation-box {
  padding: 9px 14px;
  border-radius: 10px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: 0.8rem;
  font-weight: 600;
}

.validation-box ul {
  margin: 0;
  padding-left: 18px;
}

/* SURFACE CARD */
.pk-surface-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  padding: 14px 16px;
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.surface-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.surface-head h2 {
  margin: 0;
  font-size: 1.06rem;
  font-weight: 800;
  color: var(--color-text);
}

.surface-sub {
  margin: 2px 0 0;
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.sl-legend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.sl-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.sl-dot.yes {
  background: #22c55e;
}

.sl-dot.no {
  background: #f59e0b;
  margin-left: 6px;
}

/* BONUSES */
.bonus-active-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(217, 119, 6, 0.16);
  border: 1px solid rgba(217, 119, 6, 0.4);
  color: var(--color-warning-text);
  font-size: 0.74rem;
  font-weight: 800;
}

.bonuses-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
  max-width: 100%;
}

.bonus-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  text-align: left;
  white-space: normal;
  overflow-wrap: break-word;
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.12s ease, background-color 0.15s ease;
}

.bonus-card:hover:not(:disabled) {
  border-color: var(--color-primary);
  transform: translateY(-1px);
}

.bonus-card.active {
  border-color: #d97706;
  background: rgba(245, 158, 11, 0.12);
}

.bonus-card:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.bc-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.bc-icon {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-border);
}

.bonus-card.active .bc-icon {
  background: #d97706;
  color: #ffffff;
  border-color: #d97706;
}

.bc-uses {
  font-size: 0.76rem;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
}

.bc-title {
  font-size: 0.92rem;
  font-weight: 800;
  min-width: 0;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: break-word;
}

.bc-desc {
  font-size: 0.76rem;
  line-height: 1.4;
  color: var(--color-text-secondary);
  min-width: 0;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: break-word;
}

.bc-state {
  margin-top: auto;
  font-size: 0.72rem;
  font-weight: 800;
  color: var(--color-primary);
  min-width: 0;
  max-width: 100%;
  white-space: normal;
}

.bonus-card.active .bc-state {
  color: #b45309;
}

:root[data-theme='dark'] .bonus-card.active .bc-state {
  color: #fbbf24;
}

/* HISTORY */
.history-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
}

.hr-left {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.hr-meta {
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.hr-pts {
  font-size: 0.96rem;
  font-weight: 800;
  color: var(--color-text);
  white-space: nowrap;
}

@media (max-width: 767px) {
  .pk-hero {
    padding: 13px 14px;
    gap: 10px;
  }

  .hero-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .bonuses-grid {
    grid-template-columns: 1fr;
  }

  .pk-surface-card {
    padding: 10px 8px;
    gap: 10px;
  }
}

@media (max-width: 560px) {
  .fantasy-pk-page {
    margin: 0 -12px;
    width: calc(100% + 24px);
    max-width: none;
    padding: 0 6px 28px;
    gap: 10px;
  }

  .pk-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
    padding: 5px;
  }

  .pk-tab-btn:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }

  .pk-tab-btn {
    padding: 8px 8px;
    font-size: 0.78rem;
    gap: 5px;
    white-space: normal;
    text-align: center;
    line-height: 1.2;
  }

  .pk-surface-card {
    border-radius: 10px;
    padding: 10px 8px;
  }

  .club-editor-bar {
    padding: 10px;
  }

  .ceb-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
