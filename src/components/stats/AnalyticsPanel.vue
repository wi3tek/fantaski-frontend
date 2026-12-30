<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import PriceVsRankChart from './PriceVsRankChart.vue'
import FormStrip from '@/components/FormStrip.vue'
import { buildFormStripItems, isHotForm, type RecentFormEntry } from '@/utils/formBadges'

const auth = useAuth()
const { t } = useI18n()

const props = withDefaults(
  defineProps<{
    groupedRows: any[]
    filteredVisibleAthletes: any[]
    currentHillType?: string
    defaultMinJumps?: number
    activeSection?: 'ranking' | 'chart' | 'all'
  }>(),
  {
    defaultMinJumps: 1,
    activeSection: 'all',
  },
)

const emit = defineEmits(['widen-filters', 'reset-to-wc'])

const sortKey = ref<string>(auth.hasEsm.value ? 'pointsPerPrice' : 'avgRank')
const sortOrder = ref<'asc' | 'desc'>(auth.hasEsm.value ? 'desc' : 'asc')
const expandedAthlete = ref<string | null>(null)
const mobileStatTab = ref<'basics' | 'rates' | 'hills'>('basics')
const isNarrowDesktop = ref(
  typeof window !== 'undefined' ? window.innerWidth >= 769 && window.innerWidth < 1280 : false,
)

const updateViewportFlags = () => {
  isNarrowDesktop.value = window.innerWidth >= 769 && window.innerWidth < 1280
}

onMounted(() => {
  window.addEventListener('resize', updateViewportFlags)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateViewportFlags)
})

const mobileSortOptions = computed(() => {
  const opts = [
    ...(auth.hasEsm.value ? [{ key: 'pointsPerPrice', label: t('analytics.optEff') }] : []),
    { key: 'avgRank', label: t('analytics.optAvgRank') },
    { key: 'totalPoints', label: t('analytics.optTotalPts') },
    { key: 'avgPoints', label: t('analytics.optAvgPts') },
    { key: 'hitRate30', label: t('analytics.optTop30') },
    { key: 'hitRate10', label: t('analytics.optTop10') },
    { key: 'hitRate3', label: t('analytics.optPodium') },
    { key: 'trendDiff', label: t('analytics.optTrend') },
    { key: 'stdDev', label: t('analytics.optStd') },
    { key: 'jumpCount', label: t('analytics.optJumps') },
    ...(auth.hasEsm.value ? [{ key: 'price', label: t('analytics.optPrice') }] : []),
    { key: 'name', label: t('analytics.optName') },
  ]
  return opts
})

const getTrendJumps = (name: string) => {
  return [...props.groupedRows]
    .reverse()
    .map((row) => {
      const j = row.athletes[name]
      if (!j) return null
      return {
        ...j,
        date: j.date ?? row.meta?.date,
        session_type: j.session_type ?? row.meta?.session_type,
        round: j.round ?? row.meta?.round,
        place: j.place ?? row.meta?.place,
        category: j.category ?? row.meta?.category,
        hill_size: j.hill_size ?? row.meta?.hill_size,
      }
    })
    .filter((j) => j != null)
}

const formatTrendJumpLabel = (jump: any): string => {
  const rawDate = String(jump.date || '')
  let ddmm = rawDate.slice(0, 10)
  const m = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) ddmm = `${m[3]}.${m[2]}`

  const st = String(jump.session_type || '').toUpperCase()
  let tag = ''
  if (st.includes('QUA')) tag = 'Q'
  else if (st.includes('TRIAL')) tag = 'Pr'
  else if (st.includes('TRAIN')) tag = jump.round ? `T${jump.round}` : 'T'
  else if (jump.round != null) tag = `S${jump.round}`

  return tag ? `${ddmm} • ${tag}` : ddmm
}

const getTrendChartData = (name: string, isMobile: boolean) => {
  const jumps = getTrendJumps(name)
  const W = isMobile ? 380 : 720
  const H = isMobile ? 190 : 205
  const PAD = isMobile
    ? { top: 22, right: 16, bottom: 40, left: 32 }
    : { top: 22, right: 24, bottom: 46, left: 40 }
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom

  const yScale = (rank: number) =>
    PAD.top + ((Math.min(Math.max(rank, 1), 50) - 1) / 49) * plotH

  const total = jumps.length
  const xScale = (i: number) =>
    total <= 1 ? PAD.left + plotW / 2 : PAD.left + (i / (total - 1)) * plotW

  const maxXLabels = isMobile ? 4 : 8
  const xStep = total <= maxXLabels ? 1 : Math.ceil((total - 1) / (maxXLabels - 1))

  let lastRankLabelX = -999
  const minRankGap = isMobile ? 26 : 22

  const points = jumps.map((j, i) => {
    const x = xScale(i)
    const y = yScale(j.jump_rank)
    const showXLabel =
      total === 1 ||
      i === 0 ||
      i === total - 1 ||
      (i % xStep === 0 && total - 1 - i >= Math.ceil(xStep * 0.55))

    let showRankLabel = false
    if (total <= 10 || i === 0 || i === total - 1 || x - lastRankLabelX >= minRankGap) {
      if (total <= 10 || x - lastRankLabelX >= minRankGap || i === total - 1) {
        showRankLabel = true
        lastRankLabelX = x
      }
    }

    const rank = Number(j.jump_rank)
    const dotClass =
      rank <= 3 ? 'dot-podium' : rank <= 10 ? 'dot-top10' : rank <= 30 ? 'dot-top30' : 'dot-out'

    return {
      x,
      y,
      rank,
      dotClass,
      labelTop: y < PAD.top + 18 ? y + 15 : y - 9,
      xLabel: formatTrendJumpLabel(j),
      placeSub: j.place ? `${j.place}` : '',
      showXLabel,
      showRankLabel,
      textAnchor: (i === 0 && total > 1 ? 'start' : i === total - 1 && total > 1 ? 'end' : 'middle') as 'start' | 'middle' | 'end',
    }
  })

  const path =
    points.length >= 2
      ? points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
      : ''

  const guides = [
    { rank: 1, label: '1', cls: 'top1', textCls: '' },
    { rank: 10, label: '10', cls: 'top10', textCls: 'text-good' },
    { rank: 30, label: '30', cls: 'top30', textCls: 'text-neutral' },
    { rank: 50, label: '50+', cls: 'top50', textCls: 'text-bad' },
  ].map((g) => ({ ...g, y: yScale(g.rank) }))

  return { W, H, PAD, points, path, guides }
}

const onMobileSortKeyChange = (event: Event) => {
  const nextKey = (event.target as HTMLSelectElement).value
  if (nextKey !== sortKey.value) {
    sortBy(nextKey)
  }
}

const toggleSortOrder = () => {
  sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc'
}

// --- FILTRY WEWNĘTRZNE PANELU ANALITYCZNEGO ---
const searchQuery = ref('')
const filterOnlyPriced = ref(false)
const filterOnlyScoring = ref(false)
const filterMinJumps = ref(props.defaultMinJumps)
const filterAchievement = ref<'all' | 'podium' | 'top10'>('all')

watch(
  () => props.defaultMinJumps,
  (nextDefault) => {
    filterMinJumps.value = nextDefault
  },
)

const hasActiveFilters = computed(() => {
  return (
    searchQuery.value.trim() !== '' ||
    filterOnlyPriced.value ||
    filterOnlyScoring.value ||
    filterMinJumps.value !== 1 ||
    filterAchievement.value !== 'all'
  )
})

const resetFilters = () => {
  searchQuery.value = ''
  filterOnlyPriced.value = false
  filterOnlyScoring.value = false
  filterMinJumps.value = 1
  filterAchievement.value = 'all'
}

const toggleAthleteExpansion = (name: string) => {
  expandedAthlete.value = expandedAthlete.value === name ? null : name
}

const sortBy = (key: string) => {
  if (sortKey.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    if (
      [
        'pointsPerPrice',
        'totalPoints',
        'avgPoints',
        'hitRate30',
        'hitRate20',
        'hitRate10',
        'hitRate3',
        'jumpCount',
        'trendDiff',
        'price',
      ].includes(key)
    ) {
      sortOrder.value = 'desc'
    } else {
      sortOrder.value = 'asc'
    }
  }
}

// Punkty FIS za miejsca 1-30 (oficjalna tabela Pucharu Świata)
const getPlacePoints = (rank: number): number => {
  const table: Record<number, number> = {
    1: 100, 2: 80, 3: 60, 4: 50, 5: 45, 6: 40, 7: 36, 8: 32, 9: 29, 10: 26,
    11: 24, 12: 22, 13: 20, 14: 18, 15: 16, 16: 15, 17: 14, 18: 13, 19: 12, 20: 11,
    21: 10, 22: 9, 23: 8, 24: 7, 25: 6, 26: 5, 27: 4, 28: 3, 29: 2, 30: 1
  }
  return table[rank] || 0
}

const computeMedian = (arr: number[]): number | null => {
  if (!arr.length) return null
  const sorted = [...arr].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const valMid = sorted[mid]
  if (valMid === undefined) return null
  if (sorted.length % 2 !== 0) {
    return valMid
  }
  const valPrev = sorted[mid - 1]
  if (valPrev === undefined) return valMid
  return (valPrev + valMid) / 2
}

interface AthleteStat {
  name: string
  price: number | null
  priceDelta: number | null
  recentRanks: (number | string)[]
  recentForm: RecentFormEntry[]
  hasData: boolean
  jumpCount: number
  totalPoints: number
  avgPoints: number
  pointsPerPrice: number | null
  avgRank: number | null
  medianRank: number | null
  bestRank: number | null
  worstRank: number | null
  hitRate30: number
  hitRate20: number
  hitRate10: number
  hitRate3: number
  stdDev: number | null
  trendIcon: string
  trendClass: string
  trendText: string
  trendDiff: number | null
  hillBreakdown: {
    flyingCount: number
    flyingAvg: number | null
    largeCount: number
    largeAvg: number | null
    normalCount: number
    normalAvg: number | null
    preferenceText: string
    preferenceCode?: string
  }
}

const getValueScoreClass = (val: number | null): string => {
  if (val === null) return ''
  if (val >= 25.0) return 'score-high'
  if (val >= 12.0) return 'score-med'
  return 'score-low'
}

// Obliczenie surowych wskaźników statystycznych dla każdego zawodnika
const rawAthleteAnalytics = computed<AthleteStat[]>(() => {
  if (props.groupedRows.length === 0) return []

  return props.filteredVisibleAthletes.map((athlete): AthleteStat => {
    const jumps: any[] = []
    props.groupedRows.forEach((row) => {
      if (row.athletes[athlete.name]) jumps.push(row.athletes[athlete.name])
    })

    if (jumps.length === 0) {
      return {
        name: athlete.name,
        price: athlete.price,
        priceDelta: athlete.price_delta ?? null,
        recentRanks: athlete.recent_ranks ?? [],
        recentForm: athlete.recent_form ?? [],
        hasData: false,
        jumpCount: 0,
        totalPoints: 0,
        avgPoints: 0,
        pointsPerPrice: null,
        avgRank: null,
        medianRank: null,
        bestRank: null,
        worstRank: null,
        hitRate30: 0,
        hitRate20: 0,
        hitRate10: 0,
        hitRate3: 0,
        stdDev: null,
        trendIcon: '➡️',
        trendClass: 'trend-neutral',
        trendText: t('analytics.prefNoJumps'),
        trendDiff: null,
        hillBreakdown: {
          flyingCount: 0,
          flyingAvg: null,
          largeCount: 0,
          largeAvg: null,
          normalCount: 0,
          normalAvg: null,
          preferenceText: t('analytics.prefNoJumps'),
          preferenceCode: 'none'
        }
      }
    }

    const ranksArr = jumps.map((j) => j.jump_rank).filter((r) => r != null && !isNaN(r))
    const count = ranksArr.length

    // Statystyki pozycji
    const avgRank = count ? ranksArr.reduce((a, b) => a + b, 0) / count : null
    const medianRank = computeMedian(ranksArr)
    const bestRank = count ? Math.min(...ranksArr) : null
    const worstRank = count ? Math.max(...ranksArr) : null

    // Skuteczność progowa (%)
    const hitRate30 = count ? (ranksArr.filter((r) => r <= 30).length / count) * 100 : 0
    const hitRate20 = count ? (ranksArr.filter((r) => r <= 20).length / count) * 100 : 0
    const hitRate10 = count ? (ranksArr.filter((r) => r <= 10).length / count) * 100 : 0
    const hitRate3 = count ? (ranksArr.filter((r) => r <= 3).length / count) * 100 : 0

    // Odchylenie standardowe (stabilność)
    let stdDev: number | null = null
    if (count > 1 && avgRank !== null) {
      const variance = ranksArr.reduce((a, b) => a + Math.pow(b - avgRank, 2), 0) / count
      stdDev = Math.sqrt(variance)
    }

    // Punkty FIS (suma i średnia na skok)
    const totalPoints = ranksArr.reduce((sum, rank) => sum + getPlacePoints(rank), 0)
    const avgPoints = count > 0 ? totalPoints / count : 0

    // Efektywność punktowa w przeliczeniu na cenę (Pkt / Cena)
    const pointsPerPrice =
      athlete.price && athlete.price > 0 && totalPoints > 0
        ? Number((avgPoints / athlete.price).toFixed(2))
        : null

    // Trend formy (porównanie średniej 3 ostatnich skoków do 3 poprzednich)
    let trendIcon = '➡️'
    let trendClass = 'trend-neutral'
    let trendText = t('analytics.trendNoData')
    let trendDiff: number | null = null
    if (count >= 2) {
      const last3 = ranksArr.slice(0, 3)
      const prev3 = ranksArr.slice(3, 6)
      const avgLast3 = last3.reduce((a, b) => a + b, 0) / last3.length
      const avgPrev3 = prev3.length ? prev3.reduce((a, b) => a + b, 0) / prev3.length : null

      if (avgPrev3 !== null) {
        trendDiff = avgPrev3 - avgLast3
        if (trendDiff > 2) {
          trendIcon = '⬆️'
          trendClass = 'trend-up'
          trendText = `+${trendDiff.toFixed(1)} ${t('analytics.trendPosUnit')}`
        } else if (trendDiff < -2) {
          trendIcon = '⬇️'
          trendClass = 'trend-down'
          trendText = `${trendDiff.toFixed(1)} ${t('analytics.trendPosUnit')}`
        } else {
          trendIcon = '➡️'
          trendClass = 'trend-neutral'
          trendText = `${trendDiff > 0 ? '+' : ''}${trendDiff.toFixed(1)} ${t('analytics.trendPosUnit')}`
        }
      } else {
        trendText = t('analytics.trendTooFew')
      }
    }

    // Matematyczny rozkład na typy obiektów
    const flyingJumps = jumps.filter((j) => (j.hill_type || '').toUpperCase() === 'FLYING' && j.jump_rank != null)
    const largeJumps = jumps.filter((j) => (j.hill_type || '').toUpperCase() === 'LARGE' && j.jump_rank != null)
    const normalJumps = jumps.filter((j) => (j.hill_type || '').toUpperCase() === 'NORMAL' && j.jump_rank != null)

    const flyingAvg = flyingJumps.length
      ? flyingJumps.reduce((s, j) => s + j.jump_rank, 0) / flyingJumps.length
      : null
    const largeAvg = largeJumps.length
      ? largeJumps.reduce((s, j) => s + j.jump_rank, 0) / largeJumps.length
      : null
    const normalAvg = normalJumps.length
      ? normalJumps.reduce((s, j) => s + j.jump_rank, 0) / normalJumps.length
      : null

    let preferenceText = t('analytics.prefBalanced')
    let preferenceCode = 'even'
    if (flyingAvg !== null && largeAvg !== null && flyingJumps.length >= 2 && flyingAvg < largeAvg - 2.5) {
      preferenceText = t('analytics.prefFlying', { diff: (largeAvg - flyingAvg).toFixed(1) })
      preferenceCode = 'flying'
    } else if (largeAvg !== null && flyingAvg !== null && largeJumps.length >= 2 && largeAvg < flyingAvg - 2.5) {
      preferenceText = t('analytics.prefLarge', { diff: (flyingAvg - largeAvg).toFixed(1) })
      preferenceCode = 'large'
    } else if (flyingJumps.length >= 2 && !largeJumps.length) {
      preferenceText = t('analytics.prefOnlyFlying')
      preferenceCode = 'flying'
    } else if (largeJumps.length >= 2 && !flyingJumps.length) {
      preferenceText = t('analytics.prefOnlyLarge')
      preferenceCode = 'large'
    }

    return {
      name: athlete.name,
      price: athlete.price,
      priceDelta: athlete.price_delta ?? null,
      recentRanks: athlete.recent_ranks ?? [],
      recentForm: athlete.recent_form ?? [],
      hasData: true,
      jumpCount: count,
      totalPoints,
      avgPoints,
      pointsPerPrice,
      avgRank,
      medianRank,
      bestRank,
      worstRank,
      hitRate30,
      hitRate20,
      hitRate10,
      hitRate3,
      stdDev,
      trendIcon,
      trendClass,
      trendText,
      trendDiff,
      hillBreakdown: {
        flyingCount: flyingJumps.length,
        flyingAvg,
        largeCount: largeJumps.length,
        largeAvg,
        normalCount: normalJumps.length,
        normalAvg,
        preferenceText,
        preferenceCode
      }
    }
  })
})

const athletesWithDataCount = computed(
  () => rawAthleteAnalytics.value.filter((a) => a.hasData && a.jumpCount > 0).length,
)

const hasPricedChartData = computed(() =>
  filteredAnalytics.value.some((a) => a.hasData && a.price),
)

watch(
  rawAthleteAnalytics,
  (list) => {
    const maxJumps = list.reduce((mx, a) => Math.max(mx, a.jumpCount), 0)
    if (maxJumps > 0 && filterMinJumps.value > maxJumps) {
      filterMinJumps.value = 1
    }
  },
  { immediate: true },
)

watch(
  () => props.defaultMinJumps,
  (nextDefault) => {
    const maxJumps = rawAthleteAnalytics.value.reduce((mx, a) => Math.max(mx, a.jumpCount), 0)
    filterMinJumps.value = maxJumps > 0 && nextDefault > maxJumps ? 1 : nextDefault
  },
)

// Filtrowanie i sortowanie listy zawodników
const filteredAnalytics = computed<AthleteStat[]>(() => {
  let list = rawAthleteAnalytics.value

  // 1. Wyszukiwanie po nazwisku
  const q = searchQuery.value.trim().toLowerCase()
  if (q) {
    list = list.filter((a) => a.name.toLowerCase().includes(q))
  }

  // 2. Tylko wycenieni
  if (filterOnlyPriced.value) {
    list = list.filter((a) => a.price !== null && a.price > 0)
  }

  // 3. Tylko punktujący (Top 30 > 0)
  if (filterOnlyScoring.value) {
    list = list.filter((a) => a.totalPoints > 0 || a.hitRate30 > 0)
  }

  // 4. Minimalna liczba skoków
  if (filterMinJumps.value > 1) {
    list = list.filter((a) => a.jumpCount >= filterMinJumps.value)
  }

  // 5. Osiągnięcia w czołówce
  if (filterAchievement.value === 'podium') {
    list = list.filter((a) => a.hitRate3 > 0)
  } else if (filterAchievement.value === 'top10') {
    list = list.filter((a) => a.hitRate10 > 0)
  }

  // Sortowanie
  return [...list].sort((a, b) => {
    if (!a.hasData && !b.hasData) return 0
    if (!a.hasData) return 1
    if (!b.hasData) return -1

    const key = sortKey.value as keyof AthleteStat
    const valA = a[key]
    const valB = b[key]

    if (valA === null || valA === undefined) return 1
    if (valB === null || valB === undefined) return -1

    if (typeof valA === 'string') {
      return sortOrder.value === 'asc'
        ? (valA as string).localeCompare(valB as string, 'pl')
        : (valB as string).localeCompare(valA as string, 'pl')
    }

    return sortOrder.value === 'asc'
      ? (valA as number) - (valB as number)
      : (valB as number) - (valA as number)
  })
})

// Liderzy Statystyczni w Wybranych Zawodach (Obiektywne Fakty Liczbowe)
const statisticalLeaders = computed(() => {
  const active = rawAthleteAnalytics.value.filter((a) => a.hasData && a.jumpCount > 0)
  if (active.length === 0) return null

  // 1. Najwyższy wskaźnik efektywności (Pkt / Cena) - min. 2 skoki i cena
  const pricedAndScoring = active.filter(
    (a) => a.price && a.price > 0 && a.totalPoints > 0 && a.jumpCount >= 2 && a.pointsPerPrice !== null
  )
  const mostEfficient = pricedAndScoring.length > 0
    ? [...pricedAndScoring].sort((a, b) => (b.pointsPerPrice ?? 0) - (a.pointsPerPrice ?? 0))[0]
    : null

  // 2. Najwyższa regularność Top 30 (min. 2 skoki)
  const regulars = active.filter((a) => a.jumpCount >= 2 && a.hitRate30 > 0)
  const mostConsistent30 = regulars.length > 0
    ? [...regulars].sort((a, b) => {
        if (b.hitRate30 !== a.hitRate30) return b.hitRate30 - a.hitRate30
        return (a.avgRank ?? 99) - (b.avgRank ?? 99)
      })[0]
    : null

  // 3. Najwięcej miejsc na podium / w Top 10
  const podiumAthletes = active.filter((a) => a.hitRate3 > 0 || a.hitRate10 > 0)
  const topPodium = podiumAthletes.length > 0
    ? [...podiumAthletes].sort((a, b) => {
        if (b.hitRate3 !== a.hitRate3) return b.hitRate3 - a.hitRate3
        if (b.hitRate10 !== a.hitRate10) return b.hitRate10 - a.hitRate10
        return (a.avgRank ?? 99) - (b.avgRank ?? 99)
      })[0]
    : null

  // 4. Najwyższa powtarzalność odległości (najniższe odchylenie standardowe sigma, min. 3 skoki)
  const stable = active.filter((a) => a.jumpCount >= 3 && a.stdDev !== null)
  const lowestVariance = stable.length > 0
    ? [...stable].sort((a, b) => (a.stdDev ?? 99) - (b.stdDev ?? 99))[0]
    : null

  return { mostEfficient, mostConsistent30, topPodium, lowestVariance }
})

const valueTop20Threshold = computed<number | null>(() => {
  if (!auth.hasEsm.value) return null
  const eligible = rawAthleteAnalytics.value
    .filter((a) => a.hasData && a.jumpCount >= 3 && a.pointsPerPrice !== null && a.pointsPerPrice > 0)
    .map((a) => a.pointsPerPrice as number)
    .sort((a, b) => b - a)
  if (eligible.length === 0) return null
  const topCount = Math.max(1, Math.ceil(eligible.length * 0.2))
  return eligible[topCount - 1] ?? null
})

const getRowBadge = (stat: AthleteStat): 'value' | 'hot' | null => {
  if (
    auth.hasEsm.value &&
    valueTop20Threshold.value !== null &&
    stat.hasData &&
    stat.jumpCount >= 3 &&
    stat.pointsPerPrice !== null &&
    stat.pointsPerPrice >= valueTop20Threshold.value
  ) {
    return 'value'
  }
  if (isHotForm(stat.recentRanks)) return 'hot'
  return null
}

const tableColspan = computed(() => {
  const proCols = auth.hasEsm.value ? 2 : 0
  const secondaryCols = isNarrowDesktop.value ? 0 : 4
  return 10 + proCols + secondaryCols
})

const emptyRowColspan = computed(() => {
  // Athlete (1) + Price (1 if esm) + Form (1) are rendered separately
  return tableColspan.value - 2 - (auth.hasEsm.value ? 1 : 0)
})
</script>

<template>
  <div>
    <div
      class="card analytics-card"
      v-if="rawAthleteAnalytics.length > 0 && props.activeSection !== 'chart'"
    >
      <div class="card-header">
        <div class="header-badge-row">
          <span class="math-badge">{{ t('analytics.mathBadge') }}</span>
          <span class="coverage-badge">
            {{ t('analytics.coverageSummary', { withData: athletesWithDataCount, total: rawAthleteAnalytics.length }) }}
          </span>
          <span v-if="currentHillType" class="hill-filter-badge">
            {{ t('common.hill') }}: <strong>{{ currentHillType }}</strong>
          </span>
          <button
            v-if="athletesWithDataCount === 0 || athletesWithDataCount < rawAthleteAnalytics.length * 0.5"
            type="button"
            class="widen-inline-btn"
            @click="emit('widen-filters')"
          >
            {{ t('analytics.widenInlineBtn') }}
          </button>
        </div>
        <h3>{{ t('analytics.title') }}</h3>
        <p class="subtitle">
          {{ t('analytics.sub') }}
        </p>
      </div>

      <!-- KAFELKI LIDERÓW STATYSTYCZNYCH Z PRÓB -->
      <div v-if="statisticalLeaders" class="insights-grid">
        <!-- 1. NAJWYŻSZA EFEKTYWNOŚĆ (ESM) -->
        <div v-if="auth.hasEsm.value && statisticalLeaders.mostEfficient" class="insight-card card-steal">
          <div class="insight-header">
            <span class="insight-badge">{{ t('analytics.leadEff') }}</span>
            <span class="insight-val">{{ statisticalLeaders.mostEfficient.pointsPerPrice?.toFixed(2) }} {{ t('analytics.effUnit') }}</span>
          </div>
          <div class="insight-body">
            <h4 class="insight-name">{{ statisticalLeaders.mostEfficient.name }}</h4>
            <div class="insight-meta">
              <span class="insight-tag" :title="t('common.priceEsmHint')">{{ t('common.priceEsm') }}: {{ Number(statisticalLeaders.mostEfficient.price).toFixed(1) }}</span>
              <span class="insight-tag">{{ t('analytics.avgPtsShort') }}: {{ statisticalLeaders.mostEfficient.avgPoints.toFixed(1) }}</span>
              <span class="insight-tag">{{ t('analytics.avgPosShort') }}: {{ statisticalLeaders.mostEfficient.avgRank?.toFixed(1) }}</span>
            </div>
            <p class="insight-hint">{{ t('analytics.leadEffHint') }}</p>
          </div>
        </div>

        <!-- 2. NAJWYŻSZA REGULARNOŚĆ TOP 30 -->
        <div v-if="statisticalLeaders.mostConsistent30" class="insight-card card-anchor">
          <div class="insight-header">
            <span class="insight-badge">{{ t('analytics.leadReg') }}</span>
            <span class="insight-val">{{ statisticalLeaders.mostConsistent30.hitRate30.toFixed(0) }}{{ t('analytics.leadRegVal') }}</span>
          </div>
          <div class="insight-body">
            <h4 class="insight-name">{{ statisticalLeaders.mostConsistent30.name }}</h4>
            <div class="insight-meta">
              <span class="insight-tag">{{ t('analytics.jumpsPrefix') }}: {{ statisticalLeaders.mostConsistent30.jumpCount }}</span>
              <span class="insight-tag">{{ t('analytics.avgPosShort') }}: {{ statisticalLeaders.mostConsistent30.avgRank?.toFixed(1) }}</span>
              <span class="insight-tag">{{ t('analytics.medianShort') }}: {{ statisticalLeaders.mostConsistent30.medianRank?.toFixed(1) }}</span>
            </div>
            <p class="insight-hint">{{ t('analytics.leadRegHint') }}</p>
          </div>
        </div>

        <!-- 3. NAJWIĘCEJ PODIUM / TOP 10 -->
        <div v-if="statisticalLeaders.topPodium" class="insight-card card-joker">
          <div class="insight-header">
            <span class="insight-badge">{{ t('analytics.leadPodium') }}</span>
            <span class="insight-val">{{ t('analytics.optPodium').replace(' (%)', '') }}: {{ statisticalLeaders.topPodium.hitRate3.toFixed(0) }}%</span>
          </div>
          <div class="insight-body">
            <h4 class="insight-name">{{ statisticalLeaders.topPodium.name }}</h4>
            <div class="insight-meta">
              <span class="insight-tag">Top 10: {{ statisticalLeaders.topPodium.hitRate10.toFixed(0) }}%</span>
              <span class="insight-tag">{{ t('analytics.bestPos', { rank: statisticalLeaders.topPodium.bestRank ?? '-' }) }}</span>
            </div>
            <p class="insight-hint">{{ t('analytics.leadPodiumHint') }}</p>
          </div>
        </div>

        <!-- 4. NAJWYŻSZA POWTARZALNOŚĆ (MIN. ODCHYLENIE SIGMA) -->
        <div v-if="statisticalLeaders.lowestVariance" class="insight-card card-trap">
          <div class="insight-header">
            <span class="insight-badge">{{ t('analytics.leadVar') }}</span>
            <span class="insight-val">σ = ±{{ statisticalLeaders.lowestVariance.stdDev?.toFixed(1) }}</span>
          </div>
          <div class="insight-body">
            <h4 class="insight-name">{{ statisticalLeaders.lowestVariance.name }}</h4>
            <div class="insight-meta">
              <span class="insight-tag">{{ t('analytics.avgPosShort') }}: {{ statisticalLeaders.lowestVariance.avgRank?.toFixed(1) }}</span>
              <span class="insight-tag">{{ t('analytics.triesPrefix') }}: {{ t('analytics.jumpsCount', { count: statisticalLeaders.lowestVariance.jumpCount }) }}</span>
            </div>
            <p class="insight-hint">{{ t('analytics.leadVarHint') }}</p>
          </div>
        </div>
      </div>

      <!-- PASEK FILTRÓW STATYSTYCZNYCH -->
      <div class="analytics-filters-toolbar">
        <div class="filter-search-box">
          <span class="search-lens">🔍</span>
          <input
            v-model="searchQuery"
            type="text"
            :placeholder="t('analytics.searchPh')"
            class="filter-search-input"
          />
          <button v-if="searchQuery" class="clear-search-btn" @click="searchQuery = ''">✕</button>
        </div>

        <div class="filter-toggles-row">
          <label v-if="auth.hasEsm.value" class="filter-checkbox-label">
            <input type="checkbox" v-model="filterOnlyPriced" />
            <span>{{ t('analytics.onlyPriced') }}</span>
          </label>

          <label class="filter-checkbox-label">
            <input type="checkbox" v-model="filterOnlyScoring" />
            <span>{{ t('analytics.onlyScoring') }}</span>
          </label>

          <div class="filter-select-wrapper">
            <label class="select-prefix">{{ t('analytics.minJumps') }}</label>
            <select v-model.number="filterMinJumps" class="filter-inline-select">
              <option :value="1">{{ t('analytics.minJumpsAll') }}</option>
              <option :value="2">{{ t('analytics.minJumpsN', { n: 2 }) }}</option>
              <option :value="3">{{ t('analytics.minJumpsN', { n: 3 }) }}</option>
              <option :value="5">{{ t('analytics.minJumpsN', { n: 5 }) }}</option>
            </select>
          </div>

          <div class="filter-select-wrapper">
            <label class="select-prefix">{{ t('analytics.achievements') }}</label>
            <select v-model="filterAchievement" class="filter-inline-select">
              <option value="all">{{ t('analytics.achAll') }}</option>
              <option value="podium">{{ t('analytics.achPodium') }}</option>
              <option value="top10">{{ t('analytics.achTop10') }}</option>
            </select>
          </div>
        </div>

        <div class="filter-stats-badge">
          <span>{{ t('analytics.shownOf', { shown: filteredAnalytics.length, total: rawAthleteAnalytics.length }) }}</span>
          <button
            v-if="hasActiveFilters"
            class="btn-reset-filters"
            @click="resetFilters"
            :title="t('analytics.resetTitle')"
          >
            ✕ {{ t('common.reset') }}
          </button>
        </div>
      </div>

      <!-- PASEK SORTOWANIA I TRYBU WIDOKU NA MOBILCE -->
      <div class="mobile-analytics-controls mobile-only">
        <div class="mac-sort-row">
          <label for="analyticsMobileSort">{{ t('analytics.sortLabel') }}</label>
          <select
            id="analyticsMobileSort"
            :value="sortKey"
            class="mac-select"
            @change="onMobileSortKeyChange"
          >
            <option v-for="opt in mobileSortOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
          <button type="button" class="mac-order-btn" @click="toggleSortOrder">
            {{ sortOrder === 'asc' ? t('analytics.orderAsc') : t('analytics.orderDesc') }}
          </button>
        </div>

        <div class="mobile-desktop-hint">
          {{ t('common.desktopHint') }}
        </div>

        <!-- 3 ZAKŁADKI TEMATYCZNE DLA KART NA MOBILCE -->
        <div class="mac-topic-tabs" role="tablist">
          <button
            type="button"
            class="mac-topic-tab"
            :class="{ active: mobileStatTab === 'basics' }"
            @click="mobileStatTab = 'basics'"
          >
            {{ t('analytics.tabBasics') }}
          </button>
          <button
            type="button"
            class="mac-topic-tab"
            :class="{ active: mobileStatTab === 'rates' }"
            @click="mobileStatTab = 'rates'"
          >
            {{ t('analytics.tabRates') }}
          </button>
          <button
            type="button"
            class="mac-topic-tab"
            :class="{ active: mobileStatTab === 'hills' }"
            @click="mobileStatTab = 'hills'"
          >
            {{ t('analytics.tabHills') }}
          </button>
        </div>
      </div>

      <!-- KARTY ANALITYCZNE NA MOBILCE (<= 768px / landscape) -->
      <div class="analytics-mobile-list mobile-only">
        <div v-if="filteredAnalytics.length === 0" class="analytics-empty-box">
          <p class="no-data-msg-text">{{ t('analytics.noMatching') }}</p>
          <div class="analytics-empty-actions">
            <button v-if="hasActiveFilters" type="button" class="btn-ae-primary" @click="resetFilters">
              {{ t('analytics.resetTableFilters') }}
            </button>
            <button type="button" class="btn-ae-secondary" @click="emit('widen-filters')">
              {{ t('analytics.widenInlineBtn') }}
            </button>
          </div>
        </div>

        <div
          v-for="stat in filteredAnalytics"
          :key="'m_' + stat.name"
          class="analytics-m-card"
          :class="{ 'is-expanded': expandedAthlete === stat.name }"
          @click="stat.hasData ? toggleAthleteExpansion(stat.name) : null"
        >
          <div class="amc-head">
            <div class="amc-title-row">
              <div class="amc-name-col">
                <span v-if="stat.hasData" class="expansion-chevron">{{
                  expandedAthlete === stat.name ? '▼' : '▶'
                }}</span>
                <strong class="amc-athlete-name">{{ stat.name }}</strong>
              </div>
              <span v-if="auth.hasEsm.value && stat.price != null" class="amc-price-tag tabular-nums" :title="t('common.priceEsmHint')">
                ESM {{ Number(stat.price).toFixed(1) }}
              </span>
            </div>
            <div class="amc-badges-row">
              <span
                v-if="getRowBadge(stat) === 'value'"
                class="form-signal-badge badge-value"
                :title="t('form.badgeValueTitle')"
              >
                {{ t('form.badgeValue') }}
              </span>
              <span
                v-else-if="getRowBadge(stat) === 'hot'"
                class="form-signal-badge badge-hot"
                :title="t('form.badgeHotTitle')"
              >
                {{ t('form.badgeHot') }}
              </span>
              <span v-if="stat.hasData" class="amc-jumps-pill">
                {{ t('analytics.jumpsCount', { count: stat.jumpCount }) }}
              </span>
              <span v-if="stat.hasData" :class="['trend-badge', stat.trendClass]">
                {{ stat.trendIcon }} {{ stat.trendText }}
              </span>
            </div>
          </div>

          <div
            v-if="buildFormStripItems(stat.recentForm, stat.recentRanks).length > 0"
            class="amc-form-row"
          >
            <span class="amc-form-label">{{ t('athletes.thForm') }}:</span>
            <FormStrip
              :items="buildFormStripItems(stat.recentForm, stat.recentRanks)"
              :max="5"
            />
          </div>

          <template v-if="stat.hasData">
            <!-- ZAKŁADKA 1: FORMA & PUNKTY -->
            <div v-if="mobileStatTab === 'basics'" class="amc-kpi-grid" :class="{ 'cols-2': !auth.hasEsm.value }">
              <div class="amc-kpi-box">
                <span class="amc-kpi-label">{{ t('analytics.colAvgRank') }}</span>
                <strong class="amc-kpi-val">{{ stat.avgRank?.toFixed(1) || '-' }}</strong>
              </div>
              <div class="amc-kpi-box">
                <span class="amc-kpi-label">{{ t('analytics.colTotalPts') }}</span>
                <strong class="amc-kpi-val points-val">{{ stat.totalPoints }}</strong>
                <small v-if="!auth.hasEsm.value" class="amc-kpi-sub">{{ t('analytics.avgPtsShort') }} {{ stat.avgPoints.toFixed(1) }}</small>
              </div>
              <div v-if="auth.hasEsm.value" class="amc-kpi-box">
                <span class="amc-kpi-label">{{ t('analytics.colAvgPts') }}</span>
                <strong class="amc-kpi-val">{{ stat.avgPoints.toFixed(1) }}</strong>
              </div>
              <div v-if="auth.hasEsm.value" class="amc-kpi-box">
                <span class="amc-kpi-label">{{ t('analytics.colVal') }}</span>
                <strong
                  v-if="stat.pointsPerPrice !== null"
                  class="amc-kpi-val"
                  :class="getValueScoreClass(stat.pointsPerPrice)"
                >
                  {{ stat.pointsPerPrice.toFixed(2) }}
                </strong>
                <span v-else class="text-null">-</span>
              </div>
            </div>

            <!-- ZAKŁADKA 2: SKUTECZNOŚĆ % -->
            <div v-else-if="mobileStatTab === 'rates'" class="amc-rates-grid">
              <div class="amc-rate-item">
                <span class="amc-rate-lbl">Top 30</span>
                <div class="rate-cell">
                  <div class="rate-bar-track">
                    <div class="rate-bar-fill fill-top30" :style="{ width: Math.min(100, stat.hitRate30) + '%' }"></div>
                  </div>
                  <span class="rate-text">{{ stat.hitRate30.toFixed(0) }}%</span>
                </div>
              </div>
              <div class="amc-rate-item">
                <span class="amc-rate-lbl">Top 10</span>
                <div class="rate-cell">
                  <div class="rate-bar-track">
                    <div class="rate-bar-fill fill-top10" :style="{ width: Math.min(100, stat.hitRate10) + '%' }"></div>
                  </div>
                  <span class="rate-text">{{ stat.hitRate10.toFixed(0) }}%</span>
                </div>
              </div>
              <div class="amc-rate-item">
                <span class="amc-rate-lbl">{{ t('analytics.optPodium').replace(' (%)', '') }}</span>
                <div class="rate-cell">
                  <div class="rate-bar-track">
                    <div class="rate-bar-fill fill-podium" :style="{ width: Math.min(100, stat.hitRate3) + '%' }"></div>
                  </div>
                  <span class="rate-text">{{ stat.hitRate3.toFixed(0) }}%</span>
                </div>
              </div>
            </div>

            <!-- ZAKŁADKA 3: ZAKRES & SKOCZNIE -->
            <div v-else class="amc-hills-tab">
              <div class="amc-chips-row" style="border-top: none; padding-top: 0;">
                <span class="amc-chip">{{ t('analytics.colMedRank') }}: <strong>{{ stat.medianRank?.toFixed(1) || '-' }}</strong></span>
                <span v-if="stat.bestRank !== null" class="amc-chip">
                  {{ t('analytics.colRange') }}: <strong>{{ stat.bestRank }}. – {{ stat.worstRank }}.</strong>
                </span>
                <span
                  class="stat-badge"
                  :class="
                    stat.stdDev != null && stat.stdDev < 5
                      ? 'good'
                      : stat.stdDev != null && stat.stdDev > 8
                        ? 'bad'
                        : 'neutral'
                  "
                >
                  σ {{ stat.stdDev != null ? '±' + stat.stdDev.toFixed(1) : '-' }}
                </span>
              </div>
              <div class="amc-hill-detail-row">
                <span v-if="stat.hillBreakdown.flyingAvg !== null" class="amc-chip">
                  {{ t('hills.filterFlying') }}: <strong>{{ stat.hillBreakdown.flyingAvg.toFixed(1) }}</strong> ({{ stat.hillBreakdown.flyingCount }})
                </span>
                <span v-if="stat.hillBreakdown.largeAvg !== null" class="amc-chip">
                  {{ t('hills.filterLarge') }}: <strong>{{ stat.hillBreakdown.largeAvg.toFixed(1) }}</strong> ({{ stat.hillBreakdown.largeCount }})
                </span>
                <span v-if="stat.hillBreakdown.normalAvg !== null" class="amc-chip">
                  {{ t('hills.filterNormal') }}: <strong>{{ stat.hillBreakdown.normalAvg.toFixed(1) }}</strong> ({{ stat.hillBreakdown.normalCount }})
                </span>
              </div>
            </div>

            <!-- Wykres trendu po kliknięciu karty -->
            <div v-if="expandedAthlete === stat.name" class="trend-chart-container amc-chart" @click.stop>
              <div class="chart-info">
                <strong>{{ t('analytics.chartShortTitle') }}</strong>
                <button type="button" class="btn-close-chart" @click="expandedAthlete = null">{{ t('common.collapse') }}</button>
              </div>
              <svg
                v-for="chart in [getTrendChartData(stat.name, true)]"
                :key="'m_svg_' + stat.name"
                :viewBox="`0 0 ${chart.W} ${chart.H}`"
                class="trend-svg trend-svg-mobile"
              >
                <g v-for="g in chart.guides" :key="g.rank">
                  <line :x1="chart.PAD.left" :y1="g.y" :x2="chart.W - chart.PAD.right" :y2="g.y" :class="['guide-line', g.cls]" />
                  <text :x="chart.PAD.left - 6" :y="g.y + 4" text-anchor="end" :class="['axis-text axis-y', g.textCls]">{{ g.label }}</text>
                </g>

                <path v-if="chart.path" :d="chart.path" class="trend-path" />

                <g v-for="(pt, i) in chart.points" :key="'mp_' + i">
                  <g v-if="pt.showXLabel">
                    <line
                      :x1="pt.x"
                      :y1="chart.H - chart.PAD.bottom"
                      :x2="pt.x"
                      :y2="chart.H - chart.PAD.bottom + 5"
                      class="axis-tick"
                    />
                    <text
                      :x="pt.x"
                      :y="chart.H - chart.PAD.bottom + 17"
                      :text-anchor="pt.textAnchor"
                      class="axis-text axis-x-mobile date-label"
                    >
                      {{ pt.xLabel }}
                    </text>
                  </g>
                  <circle :cx="pt.x" :cy="pt.y" r="4" :class="['trend-dot', pt.dotClass]" />
                  <text
                    v-if="pt.showRankLabel"
                    :x="pt.x"
                    :y="pt.labelTop"
                    text-anchor="middle"
                    class="trend-point-label-mobile"
                  >
                    {{ pt.rank }}
                  </text>
                </g>
              </svg>
            </div>
          </template>
          <div v-else class="no-data-msg" style="padding: 8px !important;">
            {{ t('analytics.noDataRange') }}
          </div>
        </div>
      </div>

      <!-- TABELA ANALITYCZNA (WYŁĄCZNIE DESKTOP / WIĘKSZY EKRAN) -->
      <div class="analytics-table-wrapper sj-table-wrap desktop-only">
        <table class="analytics-table sj-table">
          <thead>
            <tr>
              <th
                class="th-sticky th-athlete sortable-th"
                :class="{ 'sorted-th': sortKey === 'name' }"
                @click="sortBy('name')"
                :title="t('analytics.sortNameTitle')"
              >
                {{ t('analytics.colAthlete') }} {{ sortKey === 'name' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                v-if="auth.hasEsm.value"
                class="sortable-th th-price"
                :class="{ 'sorted-th': sortKey === 'price' }"
                @click="sortBy('price')"
                :title="t('analytics.sortPriceTitle')"
              >
                {{ t('analytics.colPrice') }} {{ sortKey === 'price' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th class="th-form" :title="t('athletes.thFormTitle')">
                {{ t('athletes.thForm') }}
              </th>
              <th
                class="sortable-th th-jumps"
                :class="{ 'sorted-th': sortKey === 'jumpCount' }"
                @click="sortBy('jumpCount')"
                :title="t('analytics.sortJumpsTitle')"
              >
                {{ t('analytics.colJumps') }} {{ sortKey === 'jumpCount' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                class="sortable-th th-points"
                :class="{ 'sorted-th': sortKey === 'totalPoints' }"
                @click="sortBy('totalPoints')"
                :title="t('analytics.sortTotalPtsTitle')"
              >
                {{ t('analytics.colTotalPts') }} {{ sortKey === 'totalPoints' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                class="sortable-th th-points"
                :class="{ 'sorted-th': sortKey === 'avgPoints' }"
                @click="sortBy('avgPoints')"
                :title="t('analytics.sortAvgPtsTitle')"
              >
                {{ t('analytics.colAvgPts') }} {{ sortKey === 'avgPoints' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                v-if="auth.hasEsm.value"
                class="sortable-th th-value"
                :class="{ 'sorted-th': sortKey === 'pointsPerPrice' }"
                @click="sortBy('pointsPerPrice')"
                :title="t('analytics.sortValTitle')"
              >
                {{ t('analytics.colVal') }} {{ sortKey === 'pointsPerPrice' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                class="sortable-th th-rank"
                :class="{ 'sorted-th': sortKey === 'avgRank' }"
                @click="sortBy('avgRank')"
                :title="t('analytics.sortAvgRankTitle')"
              >
                {{ t('analytics.colAvgRank') }} {{ sortKey === 'avgRank' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                v-if="!isNarrowDesktop"
                class="sortable-th th-rank"
                :class="{ 'sorted-th': sortKey === 'medianRank' }"
                @click="sortBy('medianRank')"
                :title="t('analytics.sortMedRankTitle')"
              >
                {{ t('analytics.colMedRank') }} {{ sortKey === 'medianRank' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                v-if="!isNarrowDesktop"
                class="sortable-th th-rank"
                :class="{ 'sorted-th': sortKey === 'bestRank' }"
                @click="sortBy('bestRank')"
                :title="t('analytics.sortRangeTitle')"
              >
                {{ t('analytics.thMinMax') }} {{ sortKey === 'bestRank' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                class="sortable-th th-rate"
                :class="{ 'sorted-th': sortKey === 'hitRate30' }"
                @click="sortBy('hitRate30')"
                :title="t('analytics.sortTop30Title')"
              >
                Top 30 {{ sortKey === 'hitRate30' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                class="sortable-th th-rate"
                :class="{ 'sorted-th': sortKey === 'hitRate10' }"
                @click="sortBy('hitRate10')"
                :title="t('analytics.sortTop10Title')"
              >
                Top 10 {{ sortKey === 'hitRate10' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                class="sortable-th th-rate"
                :class="{ 'sorted-th': sortKey === 'hitRate3' }"
                @click="sortBy('hitRate3')"
                :title="t('analytics.sortPodiumTitle')"
              >
                {{ t('analytics.optPodium').replace(' (%)', '') }} {{ sortKey === 'hitRate3' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                class="sortable-th th-trend"
                :class="{ 'sorted-th': sortKey === 'trendDiff' }"
                @click="sortBy('trendDiff')"
                :title="t('analytics.sortTrendTitle')"
              >
                {{ t('analytics.colTrend') }} {{ sortKey === 'trendDiff' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th
                v-if="!isNarrowDesktop"
                class="sortable-th th-std"
                :class="{ 'sorted-th': sortKey === 'stdDev' }"
                @click="sortBy('stdDev')"
                :title="t('analytics.sortStdTitle')"
              >
                σ {{ sortKey === 'stdDev' ? (sortOrder === 'asc' ? '▲' : '▼') : '' }}
              </th>
              <th v-if="!isNarrowDesktop" class="th-profile" :title="t('analytics.sortHillsTitle')">
                {{ t('analytics.colHills') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <template v-if="filteredAnalytics.length === 0">
              <tr>
                <td :colspan="tableColspan" class="no-data-msg">
                  <div class="analytics-empty-box">
                    <p class="no-data-msg-text">{{ t('analytics.noMatching') }}</p>
                    <div class="analytics-empty-actions">
                      <button v-if="hasActiveFilters" type="button" class="btn-ae-primary" @click="resetFilters">
                        {{ t('analytics.resetTableFilters') }}
                      </button>
                      <button type="button" class="btn-ae-secondary" @click="emit('widen-filters')">
                        {{ t('analytics.widenInlineBtn') }}
                      </button>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
            <template v-for="stat in filteredAnalytics" :key="stat.name">
              <tr
                @click="stat.hasData ? toggleAthleteExpansion(stat.name) : null"
                :class="{ 'clickable-row': stat.hasData, 'is-expanded': expandedAthlete === stat.name }"
              >
                <!-- ZAWODNIK (STICKY COLUMN) -->
                <td class="td-sticky td-athlete">
                  <span v-if="stat.hasData" class="expansion-chevron">{{
                    expandedAthlete === stat.name ? '▼' : '▶'
                  }}</span>
                  <span class="athlete-name-text" :title="stat.name">{{ stat.name }}</span>
                  <span
                    v-if="getRowBadge(stat) === 'value'"
                    class="form-signal-badge badge-value"
                    :title="t('form.badgeValueTitle')"
                  >
                    {{ t('form.badgeValue') }}
                  </span>
                  <span
                    v-else-if="getRowBadge(stat) === 'hot'"
                    class="form-signal-badge badge-hot"
                    :title="t('form.badgeHotTitle')"
                  >
                    {{ t('form.badgeHot') }}
                  </span>
                </td>

                <!-- CENA (ZAWSZE WIDOCZNA, RÓWNIEŻ BEZ SKOKÓW) -->
                <td v-if="auth.hasEsm.value" class="td-price">
                  <span v-if="stat.price != null && stat.price > 0" class="badge price-badge-fantasy">
                    {{ Number(stat.price).toFixed(1) }}
                  </span>
                  <span v-else class="text-null">-</span>
                </td>

                <!-- FORMA (OSTATNIE 5 KONKURSÓW) -->
                <td class="td-form">
                  <FormStrip
                    v-if="buildFormStripItems(stat.recentForm, stat.recentRanks).length > 0"
                    :items="buildFormStripItems(stat.recentForm, stat.recentRanks)"
                    :max="5"
                  />
                  <span v-else class="text-null">-</span>
                </td>

                <template v-if="stat.hasData">
                  <!-- SKOKI -->
                  <td class="td-jumps">
                    <span class="stat-badge neutral">{{ stat.jumpCount }}</span>
                  </td>

                  <!-- SUMA PUNKTÓW FIS -->
                  <td class="td-points">
                    <strong class="points-val">{{ stat.totalPoints }}</strong>
                  </td>

                  <!-- ŚREDNIA PUNKTÓW -->
                  <td class="td-points">
                    <span class="avg-points-val">{{ stat.avgPoints.toFixed(1) }}</span>
                  </td>

                  <!-- WARTOŚĆ (PKT/CENA) -->
                  <td v-if="auth.hasEsm.value" class="td-value">
                    <div
                      v-if="stat.pointsPerPrice !== null"
                      class="value-score-box"
                      :class="getValueScoreClass(stat.pointsPerPrice)"
                      :title="t('analytics.valTitle', { avg: stat.avgPoints.toFixed(1), price: stat.price !== null ? Number(stat.price).toFixed(1) : '-' })"
                    >
                      <span class="val-num">{{ stat.pointsPerPrice.toFixed(2) }}</span>
                      <span class="val-unit">{{ t('analytics.effUnitShort') }}</span>
                    </div>
                    <span v-else class="text-null">-</span>
                  </td>

                  <!-- ŚREDNIE MIEJSCE -->
                  <td class="td-rank">
                    <strong class="rank-bold">{{ stat.avgRank?.toFixed(1) }}</strong>
                  </td>

                  <!-- MEDIANA MIEJSC -->
                  <td v-if="!isNarrowDesktop" class="td-rank">
                    <span class="median-val">{{ stat.medianRank?.toFixed(1) }}</span>
                  </td>

                  <!-- ZAKRES (MIN - MAX) -->
                  <td v-if="!isNarrowDesktop" class="td-rank">
                    <span class="range-text" v-if="stat.bestRank !== null">
                      {{ stat.bestRank }}.–{{ stat.worstRank }}.
                    </span>
                    <span v-else class="text-null">-</span>
                  </td>

                  <!-- HIT RATE TOP 30 (Z MIKRO-PASKA) -->
                  <td class="td-rate">
                    <div class="rate-cell">
                      <div class="rate-bar-track">
                        <div
                          class="rate-bar-fill fill-top30"
                          :style="{ width: Math.min(100, stat.hitRate30) + '%' }"
                        ></div>
                      </div>
                      <span class="rate-text">{{ stat.hitRate30.toFixed(0) }}%</span>
                    </div>
                  </td>

                  <!-- HIT RATE TOP 10 (Z MIKRO-PASKA) -->
                  <td class="td-rate">
                    <div class="rate-cell">
                      <div class="rate-bar-track">
                        <div
                          class="rate-bar-fill fill-top10"
                          :style="{ width: Math.min(100, stat.hitRate10) + '%' }"
                        ></div>
                      </div>
                      <span class="rate-text">{{ stat.hitRate10.toFixed(0) }}%</span>
                    </div>
                  </td>

                  <!-- HIT RATE PODIUM (Z MIKRO-PASKA) -->
                  <td class="td-rate">
                    <div class="rate-cell">
                      <div class="rate-bar-track">
                        <div
                          class="rate-bar-fill fill-podium"
                          :style="{ width: Math.min(100, stat.hitRate3) + '%' }"
                        ></div>
                      </div>
                      <span class="rate-text">{{ stat.hitRate3.toFixed(0) }}%</span>
                    </div>
                  </td>

                  <!-- TREND -->
                  <td class="td-trend">
                    <span :class="['trend-badge', stat.trendClass]">
                      {{ stat.trendIcon }} {{ stat.trendText }}
                    </span>
                  </td>

                  <!-- STABILNOŚĆ (σ) -->
                  <td v-if="!isNarrowDesktop" class="td-std">
                    <span
                      class="stat-badge"
                      :class="
                        stat.stdDev != null && stat.stdDev < 5
                          ? 'good'
                          : stat.stdDev != null && stat.stdDev > 8
                            ? 'bad'
                            : 'neutral'
                      "
                      :title="t('analytics.stdTitle', { val: stat.stdDev?.toFixed(2) || '-' })"
                    >
                      {{ stat.stdDev != null ? '±' + stat.stdDev.toFixed(1) : '-' }}
                    </span>
                  </td>

                  <!-- ROZKŁAD SKOCZNI -->
                  <td v-if="!isNarrowDesktop" class="td-profile">
                    <span class="hill-note-tag" :title="stat.hillBreakdown.preferenceText">
                      {{
                        stat.hillBreakdown.preferenceCode === 'flying'
                          ? t('hills.filterFlying')
                          : stat.hillBreakdown.preferenceCode === 'large'
                            ? t('hills.filterLarge')
                            : stat.hillBreakdown.preferenceCode === 'none'
                              ? '—'
                              : t('analytics.prefEvenTag')
                      }}
                    </span>
                  </td>
                </template>

                <td v-else :colspan="emptyRowColspan" class="no-data-msg">{{ t('analytics.noDataRange') }}</td>
              </tr>

              <!-- PANEL ROZWINIĘCIA Z WYKRESEM SPARKLINE -->
              <tr v-if="expandedAthlete === stat.name && stat.hasData" class="expansion-panel-row">
                <td :colspan="tableColspan">
                  <div class="trend-chart-container">
                    <div class="expansion-secondary-strip">
                      <span class="exp-chip">
                        {{ t('analytics.colMedRank') }}: <strong>{{ stat.medianRank?.toFixed(1) || '-' }}</strong>
                      </span>
                      <span v-if="stat.bestRank !== null" class="exp-chip">
                        {{ t('analytics.colRange') }}: <strong>{{ stat.bestRank }}.–{{ stat.worstRank }}.</strong>
                      </span>
                      <span class="exp-chip">
                        {{ t('analytics.colStd') }}:
                        <strong>{{ stat.stdDev != null ? '±' + stat.stdDev.toFixed(1) : '-' }}</strong>
                      </span>
                      <span v-if="stat.hillBreakdown.flyingAvg !== null" class="exp-chip">
                        {{ t('hills.filterFlying') }}: <strong>{{ stat.hillBreakdown.flyingAvg.toFixed(1) }}</strong> ({{ stat.hillBreakdown.flyingCount }})
                      </span>
                      <span v-if="stat.hillBreakdown.largeAvg !== null" class="exp-chip">
                        {{ t('hills.filterLarge') }}: <strong>{{ stat.hillBreakdown.largeAvg.toFixed(1) }}</strong> ({{ stat.hillBreakdown.largeCount }})
                      </span>
                      <span v-if="stat.hillBreakdown.normalAvg !== null" class="exp-chip">
                        {{ t('hills.filterNormal') }}: <strong>{{ stat.hillBreakdown.normalAvg.toFixed(1) }}</strong> ({{ stat.hillBreakdown.normalCount }})
                      </span>
                    </div>

                    <div class="chart-info">
                      <strong>{{ t('analytics.trendTitle') }}</strong>
                      <span>{{ t('analytics.collapseChartHint') }}</span>
                    </div>

                    <svg
                      v-for="chart in [getTrendChartData(stat.name, false)]"
                      :key="'d_svg_' + stat.name"
                      :viewBox="`0 0 ${chart.W} ${chart.H}`"
                      class="trend-svg"
                    >
                      <g v-for="g in chart.guides" :key="g.rank">
                        <line :x1="chart.PAD.left" :y1="g.y" :x2="chart.W - chart.PAD.right" :y2="g.y" :class="['guide-line', g.cls]" />
                        <text :x="chart.PAD.left - 8" :y="g.y + 4" text-anchor="end" :class="['axis-text axis-y', g.textCls]">{{ g.label }}</text>
                      </g>

                      <path v-if="chart.path" :d="chart.path" class="trend-path" />

                      <g v-for="(pt, i) in chart.points" :key="'dp_' + i">
                        <g v-if="pt.showXLabel">
                          <line
                            :x1="pt.x"
                            :y1="chart.H - chart.PAD.bottom"
                            :x2="pt.x"
                            :y2="chart.H - chart.PAD.bottom + 5"
                            class="axis-tick"
                          />
                          <text
                            :x="pt.x"
                            :y="chart.H - chart.PAD.bottom + 17"
                            :text-anchor="pt.textAnchor"
                            class="axis-text axis-x date-label"
                          >
                            {{ pt.xLabel }}
                          </text>
                          <text
                            v-if="pt.placeSub"
                            :x="pt.x"
                            :y="chart.H - chart.PAD.bottom + 30"
                            :text-anchor="pt.textAnchor"
                            class="axis-text axis-x place-label"
                          >
                            {{ pt.placeSub }}
                          </text>
                        </g>
                        <circle :cx="pt.x" :cy="pt.y" r="4.5" :class="['trend-dot', pt.dotClass]" />
                        <text
                          v-if="pt.showRankLabel"
                          :x="pt.x"
                          :y="pt.labelTop"
                          text-anchor="middle"
                          class="trend-point-label"
                        >
                          {{ pt.rank }}
                        </text>
                      </g>
                    </svg>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <!-- SCATTER PLOT: CENA VS ŚREDNIA POZYCJA -->
    <div
      v-if="
        auth.hasEsm.value &&
        rawAthleteAnalytics.length > 0 &&
        props.activeSection !== 'ranking'
      "
      class="card analytics-card scatter-card"
      :style="props.activeSection === 'all' ? 'margin-top: 25px' : ''"
    >
      <div class="card-header">
        <div class="header-badge-row">
          <span class="coverage-badge">
            {{ t('analytics.coverageSummary', { withData: athletesWithDataCount, total: rawAthleteAnalytics.length }) }}
          </span>
        </div>
        <h2>{{ t('analytics.scatterTitle') }}</h2>
        <p class="subtitle">{{ t('analytics.scatterSub') }}</p>
      </div>

      <div v-if="hasPricedChartData" class="scatter-container">
        <PriceVsRankChart :athletes="filteredAnalytics" />
      </div>
      <div v-else class="analytics-empty-box">
        <p class="no-data-msg-text">{{ t('analytics.chartEmptyMsg') }}</p>
        <div class="analytics-empty-actions">
          <button v-if="hasActiveFilters" type="button" class="btn-ae-primary" @click="resetFilters">
            {{ t('analytics.resetTableFilters') }}
          </button>
          <button type="button" class="btn-ae-secondary" @click="emit('widen-filters')">
            {{ t('analytics.widenInlineBtn') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.analytics-card {
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  margin-top: 12px;
  padding: 14px 16px;
}

.header-badge-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  flex-wrap: wrap;
}

.math-badge {
  display: inline-flex;
  align-items: center;
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.03em;
}

.hill-filter-badge {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
  font-size: 0.74rem;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
}

.coverage-badge {
  display: inline-flex;
  align-items: center;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  font-variant-numeric: tabular-nums;
}

.widen-inline-btn {
  display: inline-flex;
  align-items: center;
  background: var(--color-primary-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.widen-inline-btn:hover {
  border-color: var(--color-primary);
}

.analytics-empty-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 18px 12px;
  text-align: center;
}

.no-data-msg-text {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.86rem;
  font-style: normal;
}

.analytics-empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.btn-ae-primary {
  background: var(--color-primary);
  color: #ffffff;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  padding: 6px 12px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

:global(:root[data-theme='dark']) .btn-ae-primary {
  color: #0b1220;
}

.btn-ae-secondary {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 6px 12px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.btn-ae-secondary:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

/* LIDERZY STATYSTYCZNI GRID */
.insights-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin: 18px 0 22px 0;
}

@media (max-width: 1199px) {
  .insights-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 639px) {
  .insights-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}

.insight-card {
  border-radius: 10px;
  padding: 13px 14px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-card);
  transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
}

.insight-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}

.card-steal {
  border-top: 3px solid var(--color-success);
  background: linear-gradient(180deg, rgba(16, 185, 129, 0.08) 0%, transparent 55%), var(--color-surface);
}

.card-anchor {
  border-top: 3px solid var(--color-primary);
  background: linear-gradient(180deg, rgba(59, 130, 246, 0.08) 0%, transparent 55%), var(--color-surface);
}

.card-joker {
  border-top: 3px solid var(--color-warning);
  background: linear-gradient(180deg, rgba(245, 158, 11, 0.09) 0%, transparent 55%), var(--color-surface);
}

.card-trap {
  border-top: 3px solid #6366f1;
  background: linear-gradient(180deg, rgba(99, 102, 241, 0.08) 0%, transparent 55%), var(--color-surface);
}

:global(:root[data-theme="dark"]) .card-steal {
  background: linear-gradient(180deg, rgba(34, 197, 94, 0.12) 0%, transparent 58%), var(--color-surface);
}

:global(:root[data-theme="dark"]) .card-anchor {
  background: linear-gradient(180deg, rgba(56, 189, 248, 0.12) 0%, transparent 58%), var(--color-surface);
}

:global(:root[data-theme="dark"]) .card-joker {
  background: linear-gradient(180deg, rgba(245, 158, 11, 0.13) 0%, transparent 58%), var(--color-surface);
}

:global(:root[data-theme="dark"]) .card-trap {
  border-top-color: #818cf8;
  background: linear-gradient(180deg, rgba(129, 140, 248, 0.14) 0%, transparent 58%), var(--color-surface);
}

.insight-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.insight-badge {
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.card-steal .insight-badge {
  background: var(--color-success-soft);
  border-color: var(--color-success-border);
  color: var(--color-success-text);
}

.card-anchor .insight-badge {
  background: var(--color-info-soft);
  border-color: var(--color-info-border);
  color: var(--color-info-text);
}

.card-joker .insight-badge {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.card-trap .insight-badge {
  background: rgba(99, 102, 241, 0.12);
  border-color: rgba(99, 102, 241, 0.28);
  color: #4338ca;
}

:global(:root[data-theme="dark"]) .card-trap .insight-badge {
  background: rgba(129, 140, 248, 0.18);
  border-color: rgba(129, 140, 248, 0.34);
  color: #c7d2fe;
}

.insight-val {
  font-size: 0.84rem;
  font-weight: 800;
  color: var(--color-text);
  white-space: nowrap;
  flex-shrink: 0;
}

.insight-name {
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--color-text);
  margin: 0 0 6px 0;
}

.insight-meta {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.insight-tag {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-size: 0.72rem;
  padding: 1px 6px;
  border-radius: 4px;
  color: var(--color-text-secondary);
  font-weight: 600;
}

.insight-hint {
  font-size: 0.75rem;
  color: var(--color-text-muted);
  line-height: 1.35;
  margin: 0;
}

/* PASEK FILTRÓW TABELI */
.analytics-filters-toolbar {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  margin-bottom: 16px;
}

@media (max-width: 1120px) {
  .analytics-filters-toolbar {
    flex-wrap: wrap;
  }
}

.filter-search-box {
  display: flex;
  align-items: center;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 4px 8px;
  min-width: 150px;
  flex: 0 1 205px;
}

.search-lens {
  font-size: 0.85rem;
  margin-right: 6px;
  opacity: 0.6;
}

.filter-search-input {
  border: none;
  outline: none;
  background: transparent;
  color: var(--color-text);
  font-size: 0.82rem;
  width: 100%;
}

.clear-search-btn {
  background: transparent;
  border: none;
  font-size: 0.75rem;
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 0 4px;
}

.clear-search-btn:hover {
  color: var(--color-text);
}

.filter-toggles-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  flex: 1 1 auto;
  min-width: 0;
}

.filter-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
  white-space: nowrap;
}

.filter-select-wrapper {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.select-prefix {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.filter-inline-select {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: 6px;
  padding: 4px 7px;
  font-size: 0.76rem;
  color: var(--color-text-secondary);
  outline: none;
  cursor: pointer;
}

.filter-stats-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-text-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.btn-reset-filters {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
  border-radius: 4px;
  padding: 3px 8px;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-reset-filters:hover {
  background: var(--color-danger);
  color: var(--color-surface);
}

/* TABELA */
.analytics-table-wrapper {
  overflow-x: auto;
  max-height: 650px;
}

.analytics-table {
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.76rem;
  table-layout: auto;
}

.analytics-table th {
  font-size: 0.69rem;
  padding: 7px 6px;
  white-space: normal;
  line-height: 1.2;
  user-select: none;
  position: sticky;
  top: 0;
  z-index: 15;
}

.th-sticky,
.td-sticky {
  position: sticky;
  left: 0;
  background-color: var(--table-sticky-bg);
  z-index: 10;
  box-shadow: var(--table-sticky-shadow);
}

.analytics-table tbody tr:nth-child(even) .td-sticky {
  background-color: var(--table-sticky-zebra-bg);
}

.th-sticky {
  top: 0;
  z-index: 25;
  background-color: var(--table-head-bg) !important;
}

.th-sticky.sorted-th {
  background-color: var(--table-head-bg-active) !important;
}

.analytics-table td {
  padding: 6px 6px;
  white-space: nowrap;
}

.clickable-row {
  cursor: pointer;
}

.clickable-row:hover .td-sticky {
  background-color: var(--table-sticky-hover-bg);
}

.is-expanded td,
.is-expanded .td-sticky {
  background-color: var(--color-primary-soft) !important;
}

.expansion-chevron {
  font-size: 0.7rem;
  color: var(--color-text-muted);
  margin-right: 4px;
}

.athlete-name-text {
  font-weight: 700;
  color: var(--color-text);
  display: inline-block;
  max-width: 126px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
}

.price-badge-fantasy {
  color: var(--color-text);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.points-val {
  color: var(--color-primary);
  font-weight: 700;
}

.avg-points-val {
  color: var(--color-text-muted);
  font-weight: 600;
}

.value-score-box {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  font-weight: 700;
}

.score-high {
  color: var(--color-success-text);
}

.score-med {
  color: var(--color-primary);
}

.score-low {
  color: var(--color-text-muted);
}

.val-num {
  font-size: 0.82rem;
}

.val-unit {
  font-size: 0.62rem;
  opacity: 0.8;
}

.rank-bold {
  color: var(--color-text);
  font-size: 0.84rem;
}

.median-val {
  color: var(--color-text-muted);
  font-weight: 600;
}

.range-text {
  color: var(--color-text-muted);
  font-size: 0.74rem;
}

.rate-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 44px;
}

.rate-bar-track {
  flex: 1;
  min-width: 14px;
  height: 5px;
  background: var(--color-surface-subtle);
  border-radius: 3px;
  overflow: hidden;
}

.rate-bar-fill {
  height: 100%;
  border-radius: 3px;
}

.fill-top30 {
  background: #3b82f6;
}

.fill-top10 {
  background: #10b981;
}

.fill-podium {
  background: #f59e0b;
}

.rate-text {
  font-size: 0.72rem;
  font-weight: 700;
  width: 27px;
  text-align: right;
  color: var(--color-text-secondary);
}

.trend-badge {
  font-size: 0.74rem;
  font-weight: 700;
  white-space: nowrap;
}

.trend-up {
  color: var(--color-success-text);
}

.trend-down {
  color: var(--color-danger-text);
}

.trend-neutral {
  color: var(--color-text-muted);
}

.stat-badge {
  display: inline-block;
  font-size: 0.78rem;
  font-weight: 600;
}

.stat-badge.good {
  color: var(--color-success-text);
}

.stat-badge.bad {
  color: var(--color-danger-text);
}

.stat-badge.neutral {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
}

.hill-note-tag {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  font-size: 0.7rem;
  color: var(--color-text-muted);
  padding: 2px 5px;
  border-radius: 4px;
  white-space: nowrap;
  max-width: 88px;
  display: inline-block;
  overflow: hidden;
  text-overflow: ellipsis;
}

.text-null {
  color: var(--color-text-muted);
  opacity: 0.6;
}

.no-data-msg {
  text-align: center;
  color: var(--color-text-muted);
  padding: 20px !important;
  font-style: italic;
}

/* ROZSZERZENIE Z WYKRESEM */
.expansion-panel-row td {
  background: var(--color-surface-subtle);
  padding: 14px !important;
}

.expansion-secondary-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.exp-chip {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  padding: 2px 8px;
  border-radius: 5px;
}

.trend-chart-container {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  padding: 14px;
}

.chart-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.trend-svg {
  width: 100%;
  height: auto;
  max-height: 225px;
  display: block;
  overflow: visible;
}

.guide-line {
  stroke: var(--color-border-strong);
  stroke-dasharray: 4;
}

.guide-line.top1 {
  stroke: #f59e0b;
}

.guide-line.top10 {
  stroke: #10b981;
}

.guide-line.top30 {
  stroke: #3b82f6;
}

.axis-text {
  font-size: 11px;
  fill: var(--color-text-muted);
}

.axis-x {
  font-size: 10px;
}

.axis-x-mobile {
  font-size: 10.5px;
}

.date-label {
  fill: var(--color-text-secondary);
  font-weight: 700;
}

.place-label {
  fill: var(--color-text-muted);
  font-size: 9.5px;
}

.axis-tick {
  stroke: var(--color-border-strong);
  stroke-width: 1;
}

.trend-path {
  fill: none;
  stroke: var(--color-primary);
  stroke-width: 2.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.trend-dot {
  stroke: var(--color-surface);
  stroke-width: 1.5;
}

.trend-dot.dot-podium {
  fill: #f59e0b;
}

.trend-dot.dot-top10 {
  fill: #10b981;
}

.trend-dot.dot-top30 {
  fill: #2563eb;
}

.trend-dot.dot-out {
  fill: #64748b;
}

.trend-point-label {
  font-size: 10.5px;
  font-weight: 800;
  fill: var(--color-text);
}

.trend-point-label-mobile {
  font-size: 11px;
  font-weight: 800;
  fill: var(--color-text);
}

/* SCATTER CARD */
.scatter-card {
  margin-top: 24px;
}

.scatter-container {
  padding: 8px 0 4px;
}

/* ========================================================
   MOBILE UX & TABULAR NUMBERS (PORÓWNYWARKA ANALITYKA)
   ======================================================== */
.analytics-table td,
.insight-val {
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
  .amc-jumps-pill {
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--color-text-muted);
    background: var(--color-surface-subtle);
    border: 1px solid var(--color-border-subtle);
    padding: 1px 6px;
    border-radius: 9999px;
    white-space: nowrap;
  }
  .insights-grid {
    grid-template-columns: 1fr !important;
    gap: 10px;
  }
  .analytics-filters-toolbar {
    flex-direction: column;
    align-items: stretch;
    padding: 10px;
    gap: 8px;
  }
  .filter-search-box {
    flex: 0 0 auto;
    width: 100%;
    min-width: 0;
    min-height: 34px;
    box-sizing: border-box;
  }
  .filter-search-input {
    font-size: 0.8rem !important;
  }
  .filter-toggles-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    width: 100%;
    align-items: end;
  }
  .filter-select-wrapper {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .filter-checkbox-label {
    grid-column: span 2;
    font-size: 0.76rem;
  }
  .select-prefix {
    font-size: 0.68rem;
  }
  .filter-inline-select {
    width: 100%;
    font-size: 0.78rem !important;
  }
  .analytics-card {
    padding: 10px 10px;
    margin-top: 8px;
  }
  .mobile-analytics-controls {
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    background: var(--color-surface-subtle);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    margin-bottom: 10px;
  }
  .mac-sort-row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
  }
  .mac-sort-row label {
    font-size: 0.72rem;
    font-weight: 700;
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .mac-select {
    flex: 1;
    min-width: 0;
    padding: 6px 24px 6px 8px;
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: var(--color-surface);
    color: var(--color-text);
    font-size: 0.78rem !important;
    font-weight: 600;
    text-overflow: ellipsis;
  }
  .mac-order-btn {
    padding: 5px 9px;
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: var(--color-surface);
    color: var(--color-info-text);
    font-size: 0.74rem;
    font-weight: 700;
    min-height: 32px;
    flex-shrink: 0;
    white-space: nowrap;
  }
  .mac-view-switch {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    background: var(--color-border);
    padding: 3px;
    border-radius: 8px;
  }
  .mac-switch-btn {
    border: none;
    background: transparent;
    color: var(--color-text-muted);
    padding: 5px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    font-weight: 700;
    min-height: 32px;
    cursor: pointer;
  }
  .mac-switch-btn.active {
    background: var(--color-surface);
    color: var(--color-primary);
    box-shadow: var(--shadow-sm);
  }
  .analytics-mobile-list {
    flex-direction: column;
    gap: 8px;
  }
  .analytics-m-card {
    background: var(--color-surface);
    border: 1px solid var(--color-border-subtle);
    border-radius: 10px;
    padding: 10px 11px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    box-shadow: 0 2px 4px rgba(15, 23, 42, 0.04);
  }
  .analytics-m-card.is-expanded {
    border-color: var(--color-info-border);
    background: var(--color-primary-soft);
  }
  .amc-head {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .amc-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    min-width: 0;
  }
  .amc-name-col {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }
  .amc-athlete-name {
    font-size: 0.94rem;
    font-weight: 800;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .amc-price-tag {
    flex-shrink: 0;
    font-size: 0.82rem;
    font-weight: 800;
    color: var(--color-primary);
    background: var(--color-primary-soft);
    border: 1px solid var(--color-info-border);
    padding: 1px 7px;
    border-radius: 6px;
  }
  .amc-badges-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .amc-badges-row .form-signal-badge {
    margin-left: 0;
  }
  .amc-kpi-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
    background: var(--color-surface-subtle);
    border: 1px solid var(--color-border-subtle);
    border-radius: 8px;
    padding: 10px;
  }
  .amc-kpi-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 4px 2px;
    gap: 3px;
  }
  .amc-kpi-label {
    font-size: 0.62rem;
    text-transform: uppercase;
    font-weight: 700;
    color: var(--color-text-muted);
  }
  .amc-kpi-val {
    font-size: 0.84rem;
    color: var(--color-text);
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .amc-kpi-val.score-high {
    color: var(--color-success-text);
    background: transparent;
    border: none;
  }
  .amc-kpi-val.score-med {
    color: var(--color-info-text);
    background: transparent;
    border: none;
  }
  .amc-kpi-val.score-low {
    color: var(--color-text-muted);
    background: transparent;
    border: none;
  }
  .amc-kpi-sub {
    font-size: 0.68rem;
    color: var(--color-text-muted);
  }
  .amc-rates-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .amc-rate-item {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .amc-rate-lbl {
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--color-text-muted);
  }
  .amc-chips-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--color-border-subtle);
  }
  .amc-chip {
    background: var(--color-surface-subtle);
    color: var(--color-text-secondary);
    font-size: 0.72rem;
    padding: 2px 7px;
    border-radius: 5px;
  }
  .amc-chart {
    margin-top: 2px;
    padding: 10px;
  }
  .btn-close-chart {
    background: var(--color-info-soft);
    border: 1px solid var(--color-info-border);
    color: var(--color-info-text);
    border-radius: 5px;
    padding: 2px 8px;
    font-size: 0.74rem;
    font-weight: 700;
    cursor: pointer;
  }
  .analytics-table th:first-child,
  .analytics-table td:first-child {
    position: sticky;
    left: 0;
    z-index: 8;
    background: var(--color-surface);
    box-shadow: var(--table-sticky-shadow);
    min-width: 145px;
  }
  .analytics-table th:first-child {
    z-index: 10;
    background: var(--color-surface-subtle);
  }
  .trend-svg {
    width: 100%;
    height: auto;
  }
  .hill-matrix-grid,
  .comparison-cards-grid {
    grid-template-columns: 1fr !important;
  }

  .mac-fs-btn {
    width: 100%;
    padding: 6px 10px;
    border-radius: 7px;
    border: 1px solid var(--color-info-border);
    background: var(--color-info-soft);
    color: var(--color-info-text);
    font-size: 0.74rem;
    font-weight: 700;
    cursor: pointer;
  }

  .mac-topic-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 3px;
    background: var(--color-surface);
    border: 1px solid var(--color-border-subtle);
    padding: 3px;
    border-radius: var(--radius-sm);
  }

  .mac-topic-tab {
    border: none;
    background: transparent;
    color: var(--color-text-muted);
    font-size: 0.72rem;
    font-weight: 700;
    padding: 6px 4px;
    border-radius: 5px;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    text-align: center;
  }

  .mac-topic-tab.active {
    background: var(--color-primary);
    color: #ffffff;
  }

  :global(:root[data-theme="dark"]) .mac-topic-tab.active {
    color: #0b1220;
  }

  .amc-hills-tab {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .amc-hill-detail-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .mobile-desktop-hint {
    color: var(--color-text-muted);
    font-size: 0.71rem;
    font-weight: 500;
    line-height: 1.3;
    padding: 0 2px;
  }

  .amc-kpi-grid {
    grid-template-columns: repeat(2, 1fr) !important;
    gap: 10px !important;
    padding: 10px !important;
  }

  .amc-rates-grid {
    grid-template-columns: 1fr !important;
    gap: 7px !important;
  }

  .amc-rate-item {
    flex-direction: row !important;
    align-items: center;
    justify-content: space-between;
    gap: 10px !important;
  }

  .amc-rate-lbl {
    min-width: 68px;
    font-size: 0.76rem !important;
  }

  .rate-cell {
    flex: 1;
  }
}

.th-form,
.td-form {
  text-align: center;
  white-space: nowrap;
  min-width: 162px;
}

.form-signal-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  line-height: 1.3;
  white-space: nowrap;
  flex-shrink: 0;
  border: 1px solid transparent;
  vertical-align: middle;
}

.badge-hot {
  background: rgba(234, 88, 12, 0.14);
  color: #c2410c;
  border-color: rgba(234, 88, 12, 0.3);
}

.badge-value {
  background: rgba(16, 185, 129, 0.14);
  color: var(--color-success-text);
  border-color: rgba(16, 185, 129, 0.3);
}

:global(:root[data-theme="dark"]) .badge-hot {
  background: rgba(251, 146, 60, 0.18);
  color: #fdba74;
  border-color: rgba(251, 146, 60, 0.35);
}

:global(:root[data-theme="dark"]) .badge-value {
  background: rgba(52, 211, 153, 0.18);
  color: #6ee7b7;
  border-color: rgba(52, 211, 153, 0.35);
}

.amc-form-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.amc-form-label {
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--color-text-muted);
}
</style>
