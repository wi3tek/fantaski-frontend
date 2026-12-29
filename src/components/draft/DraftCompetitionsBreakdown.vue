<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'

export interface BreakdownCompetition {
  id: string
  event_place: string
  date: string
  country?: string
  hill_size?: number | null
  hill_type?: string
}

export interface BreakdownPickEvent {
  session_id?: string
  event_place?: string
  date?: string
  rank?: number | null
  points?: number
}

export interface BreakdownPick {
  fis_code?: string | number
  full_name?: string
  country_code?: string
  competitor_id_from_url?: string | number
  round?: number
  points?: number
  events?: BreakdownPickEvent[]
}

export interface BreakdownStandingRow {
  user_id: string
  name: string
  picture?: string
  draft_order?: number
  rank?: number
  total_points?: number
  picks_count?: number
  picks?: BreakdownPick[]
}

interface ScorerItem {
  fis_code: string
  full_name: string
  country_code: string
  rank: number | null
  points: number
  tier: 'podium' | 'top10' | 'top30' | 'zero'
}

interface CompetitionManagerRow {
  userId: string
  name: string
  picture: string
  isMe: boolean
  draftOrder: number
  eventPts: number
  cumulativePts: number
  eventRank: number
  cumRank: number
  rankDelta: number
  isEventWinner: boolean
  scoringAthletesCount: number
  totalAthletesCount: number
  scorers: ScorerItem[]
  rawStanding: BreakdownStandingRow
}

interface CompetitionAccordionItem {
  comp: BreakdownCompetition
  roundNumber: number
  isLatest: boolean
  winnerPts: number
  winnerNames: string[]
  myRow: CompetitionManagerRow | null
  rowsByEvent: CompetitionManagerRow[]
  rowsByCumulative: CompetitionManagerRow[]
}

type TableMode = 'perEvent' | 'cumulative'

const props = withDefaults(
  defineProps<{
    standings: BreakdownStandingRow[]
    countedCompetitions: BreakdownCompetition[]
    currentUserId?: string
  }>(),
  {
    currentUserId: '',
  }
)

const emit = defineEmits<{
  (e: 'selectPlayer', row: BreakdownStandingRow): void
}>()

const { t } = useI18n()

const mode = ref<TableMode>('perEvent')
const expandedCompIds = ref<string[]>([])
const expandedManagerKeys = ref<Record<string, boolean>>({})

const roundPts = (val: number): number => {
  const rounded = Math.round(val * 10) / 10
  return Math.abs(rounded) < 1e-9 ? 0 : rounded
}

const formatPts = (val: number): string => {
  const r = roundPts(val)
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

const getTier = (rank: number | null, points: number): ScorerItem['tier'] => {
  if (points <= 0) return 'zero'
  if (rank !== null && rank >= 1 && rank <= 3) return 'podium'
  if (rank !== null && rank <= 10) return 'top10'
  return 'top30'
}

const getInitials = (name: string): string => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase()
}

// Obliczamy wyniki w kolejności chronologicznej (narastająco + zmiany miejsc),
// a następnie odwracamy tablicę, aby najświeższy konkurs zawsze był na górze.
const competitionItemsNewestFirst = computed<CompetitionAccordionItem[]>(() => {
  const comps = props.countedCompetitions || []
  const standings = props.standings || []
  if (comps.length === 0 || standings.length === 0) return []

  const runningTotals = new Map<string, number>()
  const prevRanks = new Map<string, number>()

  for (const s of standings) {
    runningTotals.set(s.user_id, 0)
  }

  const chronological: CompetitionAccordionItem[] = comps.map((comp, compIdx) => {
    const baseRows: CompetitionManagerRow[] = standings.map((row) => {
      const picks = row.picks || []
      let eventPts = 0
      const scorers: ScorerItem[] = []

      for (const pk of picks) {
        let pickPts = 0
        let bestRank: number | null = null
        for (const ev of pk.events || []) {
          if (String(ev.session_id || '') !== String(comp.id)) continue
          pickPts = roundPts(pickPts + Number(ev.points || 0))
          if (typeof ev.rank === 'number' && ev.rank > 0) {
            if (bestRank === null || ev.rank < bestRank) {
              bestRank = ev.rank
            }
          }
        }
        eventPts = roundPts(eventPts + pickPts)
        scorers.push({
          fis_code: String(pk.fis_code ?? ''),
          full_name: pk.full_name || '',
          country_code: pk.country_code || '',
          rank: bestRank,
          points: pickPts,
          tier: getTier(bestRank, pickPts),
        })
      }

      scorers.sort((a, b) => b.points - a.points || (a.rank ?? 999) - (b.rank ?? 999) || a.full_name.localeCompare(b.full_name))

      const nextCumulative = roundPts((runningTotals.get(row.user_id) || 0) + eventPts)
      runningTotals.set(row.user_id, nextCumulative)

      return {
        userId: row.user_id,
        name: row.name,
        picture: row.picture || '',
        isMe: Boolean(props.currentUserId && row.user_id === props.currentUserId),
        draftOrder: Number(row.draft_order || 0),
        eventPts,
        cumulativePts: nextCumulative,
        eventRank: 1,
        cumRank: 1,
        rankDelta: 0,
        isEventWinner: false,
        scoringAthletesCount: scorers.filter((s) => s.points > 0).length,
        totalAthletesCount: picks.length,
        scorers,
        rawStanding: row,
      }
    })

    // Pozycje narastająco (tie-break spójny z backendem i DraftProgressChart)
    const sortedCumulative = [...baseRows].sort((a, b) => {
      if (b.cumulativePts !== a.cumulativePts) return b.cumulativePts - a.cumulativePts
      if (a.draftOrder !== b.draftOrder) return a.draftOrder - b.draftOrder
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    })

    sortedCumulative.forEach((m, idx) => {
      const rank = idx + 1
      m.cumRank = rank
      const prev = prevRanks.get(m.userId)
      m.rankDelta = compIdx > 0 && prev !== undefined ? prev - rank : 0
      prevRanks.set(m.userId, rank)
    })

    // Pozycje w pojedynczym konkursie
    const sortedEvent = [...baseRows].sort((a, b) => {
      if (b.eventPts !== a.eventPts) return b.eventPts - a.eventPts
      if (b.cumulativePts !== a.cumulativePts) return b.cumulativePts - a.cumulativePts
      if (a.draftOrder !== b.draftOrder) return a.draftOrder - b.draftOrder
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    })

    let lastPts: number | null = null
    let lastRank = 1
    const topEventPts = sortedEvent[0]?.eventPts ?? 0

    sortedEvent.forEach((m, idx) => {
      if (lastPts !== null && m.eventPts === lastPts) {
        m.eventRank = lastRank
      } else {
        m.eventRank = idx + 1
        lastRank = m.eventRank
        lastPts = m.eventPts
      }
      m.isEventWinner = topEventPts > 0 && m.eventPts === topEventPts
    })

    const winnerNames =
      topEventPts > 0
        ? sortedEvent.filter((m) => m.isEventWinner).map((m) => m.name)
        : []

    const myRow = baseRows.find((m) => m.isMe) || null

    return {
      comp,
      roundNumber: compIdx + 1,
      isLatest: compIdx === comps.length - 1,
      winnerPts: topEventPts,
      winnerNames,
      myRow,
      rowsByEvent: sortedEvent,
      rowsByCumulative: sortedCumulative,
    }
  })

  return chronological.reverse()
})

// Domyślnie otwieramy najświeższy konkurs (pierwszy od góry)
watch(
  () => competitionItemsNewestFirst.value.map((i) => i.comp.id).join('|'),
  () => {
    const first = competitionItemsNewestFirst.value[0]
    if (!first) {
      expandedCompIds.value = []
      return
    }
    const validIds = new Set(competitionItemsNewestFirst.value.map((i) => i.comp.id))
    const preserved = expandedCompIds.value.filter((id) => validIds.has(id))
    expandedCompIds.value = preserved.length > 0 ? preserved : [first.comp.id]
  },
  { immediate: true }
)

const isCompExpanded = (compId: string) => expandedCompIds.value.includes(compId)

const toggleComp = (compId: string) => {
  if (isCompExpanded(compId)) {
    expandedCompIds.value = expandedCompIds.value.filter((id) => id !== compId)
  } else {
    expandedCompIds.value = [...expandedCompIds.value, compId]
  }
}

const expandAll = () => {
  expandedCompIds.value = competitionItemsNewestFirst.value.map((item) => item.comp.id)
}

const collapseAll = () => {
  expandedCompIds.value = []
}

const allExpanded = computed(
  () =>
    competitionItemsNewestFirst.value.length > 0 &&
    expandedCompIds.value.length === competitionItemsNewestFirst.value.length
)

const managerExpandKey = (compId: string, userId: string) => `${compId}__${userId}`

const isManagerExpanded = (compId: string, userId: string) =>
  Boolean(expandedManagerKeys.value[managerExpandKey(compId, userId)])

const toggleManagerRow = (compId: string, userId: string) => {
  const key = managerExpandKey(compId, userId)
  expandedManagerKeys.value = {
    ...expandedManagerKeys.value,
    [key]: !expandedManagerKeys.value[key],
  }
}

const getActiveRows = (item: CompetitionAccordionItem): CompetitionManagerRow[] =>
  mode.value === 'perEvent' ? item.rowsByEvent : item.rowsByCumulative

const getDisplayRank = (row: CompetitionManagerRow): number =>
  mode.value === 'perEvent' ? row.eventRank : row.cumRank

const formatWinnerLabel = (names: string[]): string => {
  if (names.length === 0) return '—'
  if (names.length === 1) return names[0]!
  return `${names[0]} +${names.length - 1}`
}
</script>

<template>
  <section class="dcb-shell">
    <!-- GÓRNY PASEK STEROWANIA -->
    <div class="dcb-toolbar">
      <div class="dcb-heading">
        <div class="dcb-eyebrow">{{ t('draft.subTabCompetitions') }}</div>
        <h3>{{ t('draft.compsTitle') }}</h3>
        <p class="dcb-subtitle">
          {{ t('draft.compsSubtitle', { count: competitionItemsNewestFirst.length }) }}
        </p>
      </div>

      <div v-if="competitionItemsNewestFirst.length > 0" class="dcb-controls">
        <div class="dcb-segmented" role="tablist">
          <button
            type="button"
            class="dcb-seg-btn"
            :class="{ active: mode === 'perEvent' }"
            role="tab"
            :aria-selected="mode === 'perEvent'"
            @click="mode = 'perEvent'"
          >
            {{ t('draft.compsModeEvent') }}
          </button>
          <button
            type="button"
            class="dcb-seg-btn"
            :class="{ active: mode === 'cumulative' }"
            role="tab"
            :aria-selected="mode === 'cumulative'"
            @click="mode = 'cumulative'"
          >
            {{ t('draft.compsModeCumulative') }}
          </button>
        </div>

        <div class="dcb-bulk-actions">
          <button
            v-if="!allExpanded"
            type="button"
            class="dcb-ghost-btn"
            @click="expandAll"
          >
            {{ t('draft.compsExpandAll') }}
          </button>
          <button
            v-if="expandedCompIds.length > 0"
            type="button"
            class="dcb-ghost-btn"
            @click="collapseAll"
          >
            {{ t('draft.compsCollapseAll') }}
          </button>
        </div>
      </div>
    </div>

    <!-- PUSTY STAN -->
    <div v-if="competitionItemsNewestFirst.length === 0" class="dcb-empty">
      <div class="dcb-empty-icon" aria-hidden="true">📅</div>
      <h4>{{ t('draft.compsEmptyTitle') }}</h4>
      <p>{{ t('draft.compsEmptySub') }}</p>
    </div>

    <!-- LISTA ROZWIJANYCH KONKURSÓW (NAJNOWSZY NA GÓRZE) -->
    <div v-else class="dcb-list">
      <article
        v-for="item in competitionItemsNewestFirst"
        :key="item.comp.id"
        class="dcb-comp-card"
        :class="{ 'is-open': isCompExpanded(item.comp.id), 'is-latest': item.isLatest }"
      >
        <!-- NAGŁÓWEK AKORDEONU -->
        <button
          type="button"
          class="dcb-comp-trigger"
          :aria-expanded="isCompExpanded(item.comp.id)"
          @click="toggleComp(item.comp.id)"
        >
          <div class="dcb-comp-left">
            <span class="dcb-round-badge">#{{ item.roundNumber }}</span>
            <div class="dcb-comp-title-wrap">
              <div class="dcb-comp-title-line">
                <CountryFlag v-if="item.comp.country" :code="item.comp.country" size="sm" />
                <strong class="dcb-comp-place">{{ item.comp.event_place }}</strong>
                <span v-if="item.comp.hill_size" class="dcb-hill-pill">HS{{ item.comp.hill_size }}</span>
                <span v-if="item.isLatest" class="dcb-latest-pill">{{ t('draft.compsLatestTag') }}</span>
              </div>
              <span class="dcb-comp-date">{{ item.comp.date }}</span>
            </div>
          </div>

          <div class="dcb-comp-right">
            <div class="dcb-summary-pills">
              <span v-if="item.winnerNames.length > 0" class="dcb-pill winner">
                <span class="dcb-pill-label">🏆 {{ t('draft.compsWinnerBadge') }}:</span>
                <strong>{{ formatWinnerLabel(item.winnerNames) }}</strong>
                <span class="dcb-pill-val">+{{ formatPts(item.winnerPts) }}</span>
              </span>

              <span v-if="item.myRow" class="dcb-pill me">
                <span class="dcb-pill-label">{{ t('draft.compsYourScore') }}:</span>
                <strong v-if="mode === 'perEvent'">+{{ formatPts(item.myRow.eventPts) }}</strong>
                <strong v-else>{{ formatPts(item.myRow.cumulativePts) }} (#{{ item.myRow.cumRank }})</strong>
              </span>
            </div>

            <span class="dcb-chevron" :class="{ rotated: isCompExpanded(item.comp.id) }" aria-hidden="true">▾</span>
          </div>
        </button>

        <!-- ZAWARTOŚĆ ROZWINIĘTEGO KONKURSU -->
        <div v-if="isCompExpanded(item.comp.id)" class="dcb-comp-body">
          <div class="dcb-comp-subbar">
            <div class="dcb-col-heads">
              <span class="dcb-ch-pos">{{ t('draft.thPos') }}</span>
              <span class="dcb-ch-player">{{ t('draft.thPlayer') }}</span>
              <span class="dcb-ch-event">{{ t('draft.compsThEventPts') }}</span>
              <span class="dcb-ch-total">{{ t('draft.compsThTotalPts') }}</span>
              <span class="dcb-ch-trend">{{ t('draft.compsThTrend') }}</span>
            </div>
            <RouterLink
              :to="`/sessions/${encodeURIComponent(item.comp.id)}`"
              class="dcb-session-link"
            >
              {{ t('draft.compsOpenSession') }}
            </RouterLink>
          </div>

          <div class="dcb-rows">
            <div
              v-for="row in getActiveRows(item)"
              :key="`${item.comp.id}_${row.userId}`"
              class="dcb-row-wrap"
              :class="{
                'is-me': row.isMe,
                'is-winner': mode === 'perEvent' && row.isEventWinner,
                'is-expanded': isManagerExpanded(item.comp.id, row.userId),
              }"
            >
              <button
                type="button"
                class="dcb-manager-row"
                :aria-expanded="isManagerExpanded(item.comp.id, row.userId)"
                @click="toggleManagerRow(item.comp.id, row.userId)"
              >
                <!-- POZYCJA -->
                <div class="dcb-cell-pos">
                  <span
                    class="dcb-rank-badge"
                    :class="{
                      gold: getDisplayRank(row) === 1,
                      silver: getDisplayRank(row) === 2,
                      bronze: getDisplayRank(row) === 3,
                    }"
                  >
                    {{ getDisplayRank(row) }}
                  </span>
                </div>

                <!-- GRACZ -->
                <div class="dcb-cell-player">
                  <span class="dcb-avatar-wrap">
                    <img v-if="row.picture" :src="row.picture" :alt="row.name" class="dcb-avatar" loading="lazy" />
                    <span v-else class="dcb-avatar-fallback">{{ getInitials(row.name) }}</span>
                  </span>
                  <div class="dcb-player-meta">
                    <div class="dcb-player-name-line">
                      <strong class="dcb-player-name">{{ row.name }}</strong>
                      <span v-if="row.isMe" class="dcb-me-tag">{{ t('draft.youTag') }}</span>
                      <span v-if="row.isEventWinner && mode === 'perEvent'" class="dcb-win-dot" :title="t('draft.compsWinnerBadge')">🏆</span>
                    </div>
                    <div class="dcb-player-sub">
                      <span>{{ t('draft.compsScorersCount', { scored: row.scoringAthletesCount, total: row.totalAthletesCount }) }}</span>
                      <span class="dcb-mobile-secondary">
                        <template v-if="mode === 'perEvent'">
                          • {{ t('draft.compsThTotalPts') }}: {{ formatPts(row.cumulativePts) }} (#{{ row.cumRank }})
                        </template>
                        <template v-else>
                          • +{{ formatPts(row.eventPts) }} {{ t('common.pts') }}
                        </template>
                      </span>
                    </div>
                  </div>
                </div>

                <!-- PUNKTY W KONKURSIE (DESKTOP/TABLET) -->
                <div class="dcb-cell-event" :class="{ 'is-primary': mode === 'perEvent' }">
                  <span
                    class="dcb-event-pts"
                    :class="{
                      'is-top': row.isEventWinner && row.eventPts > 0,
                      'is-positive': !row.isEventWinner && row.eventPts > 0,
                      'is-zero': row.eventPts <= 0,
                    }"
                  >
                    +{{ formatPts(row.eventPts) }}
                  </span>
                </div>

                <!-- SUMA NARASTAJĄCO (DESKTOP/TABLET) -->
                <div class="dcb-cell-total" :class="{ 'is-primary': mode === 'cumulative' }">
                  <strong>{{ formatPts(row.cumulativePts) }}</strong>
                  <span class="dcb-cum-rank-mini">#{{ row.cumRank }}</span>
                </div>

                <!-- TREND POZYCJI -->
                <div class="dcb-cell-trend">
                  <span v-if="row.rankDelta > 0" class="dcb-delta up">▲{{ row.rankDelta }}</span>
                  <span v-else-if="row.rankDelta < 0" class="dcb-delta down">▼{{ Math.abs(row.rankDelta) }}</span>
                  <span v-else class="dcb-delta flat">—</span>
                </div>

                <!-- KOMPAKTOWA PRAWY BLOK MOBILE -->
                <div class="dcb-mobile-metric">
                  <template v-if="mode === 'perEvent'">
                    <strong
                      class="dcb-mob-pts"
                      :class="{
                        'is-top': row.isEventWinner && row.eventPts > 0,
                        'is-positive': !row.isEventWinner && row.eventPts > 0,
                        'is-zero': row.eventPts <= 0,
                      }"
                    >
                      +{{ formatPts(row.eventPts) }}
                    </strong>
                    <span class="dcb-mob-unit">{{ t('common.pts') }}</span>
                  </template>
                  <template v-else>
                    <strong class="dcb-mob-pts is-cum">{{ formatPts(row.cumulativePts) }}</strong>
                    <span
                      v-if="row.rankDelta > 0"
                      class="dcb-delta up"
                    >
                      ▲{{ row.rankDelta }}
                    </span>
                    <span
                      v-else-if="row.rankDelta < 0"
                      class="dcb-delta down"
                    >
                      ▼{{ Math.abs(row.rankDelta) }}
                    </span>
                    <span v-else class="dcb-delta flat">—</span>
                  </template>
                </div>

                <span class="dcb-row-caret" :class="{ rotated: isManagerExpanded(item.comp.id, row.userId) }" aria-hidden="true">▾</span>
              </button>

              <!-- ROZWINIĘCI SKOCZKOWIE GRACZA W TYM KONKURSIE -->
              <div v-if="isManagerExpanded(item.comp.id, row.userId)" class="dcb-scorers-panel">
                <div v-if="row.scorers.length === 0" class="dcb-no-scorers">
                  {{ t('draft.compsNoScorers') }}
                </div>
                <div v-else class="dcb-scorers-grid">
                  <div
                    v-for="sc in row.scorers"
                    :key="`${item.comp.id}_${row.userId}_${sc.fis_code}`"
                    class="dcb-scorer-chip"
                    :class="`tier-${sc.tier}`"
                  >
                    <div class="dcb-sc-left">
                      <CountryFlag v-if="sc.country_code" :code="sc.country_code" size="xs" />
                      <span class="dcb-sc-name">{{ sc.full_name }}</span>
                    </div>
                    <div class="dcb-sc-right">
                      <span v-if="sc.rank !== null" class="dcb-sc-rank">#{{ sc.rank }}</span>
                      <span v-else class="dcb-sc-dns">{{ t('draft.lastEventNoStart') }}</span>
                      <strong class="dcb-sc-pts" :class="`pts-${sc.tier}`">
                        {{ sc.points > 0 ? `+${formatPts(sc.points)}` : '0' }}
                      </strong>
                    </div>
                  </div>
                </div>
                <div class="dcb-scorers-footer">
                  <button
                    type="button"
                    class="dcb-player-history-btn"
                    @click="emit('selectPlayer', row.rawStanding)"
                  >
                    {{ t('draft.compsFullPlayerBtn') }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.dcb-shell {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

/* Toolbar */
.dcb-toolbar {
  background: linear-gradient(135deg, #0f172a 0%, #172554 100%);
  color: #f8fafc;
  border: 1px solid #1e3a8a;
  border-radius: 14px;
  padding: 18px 20px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
}

.dcb-eyebrow {
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #38bdf8;
  margin-bottom: 3px;
}

.dcb-heading h3 {
  margin: 0 0 3px;
  font-size: 1.12rem;
  color: #ffffff;
}

.dcb-subtitle {
  margin: 0;
  font-size: 0.8rem;
  color: #cbd5e1;
}

.dcb-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.dcb-segmented {
  display: inline-flex;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 10px;
  padding: 3px;
  gap: 3px;
}

.dcb-seg-btn {
  background: transparent;
  color: #cbd5e1;
  border: none;
  border-radius: 7px;
  padding: 7px 13px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s, color 0.14s;
}

.dcb-seg-btn:hover {
  color: #ffffff;
}

.dcb-seg-btn.active {
  background: #38bdf8;
  color: #0f172a;
  font-weight: 800;
}

.dcb-bulk-actions {
  display: inline-flex;
  gap: 6px;
}

.dcb-ghost-btn {
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.24);
  color: #f8fafc;
  border-radius: 8px;
  padding: 7px 11px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.dcb-ghost-btn:hover {
  background: rgba(255, 255, 255, 0.18);
}

/* Empty state */
.dcb-empty {
  background: var(--color-surface);
  border: 1px dashed var(--color-border);
  border-radius: 14px;
  padding: 36px 20px;
  text-align: center;
  color: var(--color-text-secondary);
}

.dcb-empty-icon {
  font-size: 2rem;
  margin-bottom: 6px;
}

.dcb-empty h4 {
  margin: 0 0 4px;
  color: var(--color-text);
}

.dcb-empty p {
  margin: 0;
  font-size: 0.86rem;
  color: var(--color-text-muted);
}

/* Accordion list */
.dcb-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dcb-comp-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: var(--shadow-card);
  transition: border-color 0.15s ease;
}

.dcb-comp-card.is-latest {
  border-color: var(--color-primary);
}

.dcb-comp-card.is-open {
  border-color: var(--color-primary);
}

.dcb-comp-trigger {
  width: 100%;
  background: var(--color-surface);
  border: none;
  padding: 12px 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  text-align: left;
  transition: background 0.14s ease;
}

.dcb-comp-trigger:hover {
  background: var(--color-surface-subtle);
}

.dcb-comp-card.is-open .dcb-comp-trigger {
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border);
}

.dcb-comp-left {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.dcb-round-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 30px;
  padding: 0 7px;
  border-radius: 8px;
  background: #0f172a;
  color: #38bdf8;
  font-size: 0.78rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.dcb-comp-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dcb-comp-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.dcb-comp-place {
  font-size: 0.96rem;
  color: var(--color-text);
}

.dcb-hill-pill {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.68rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 4px;
}

.dcb-latest-pill {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
  font-size: 0.66rem;
  font-weight: 800;
  padding: 1px 7px;
  border-radius: 999px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.dcb-comp-date {
  font-size: 0.76rem;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.dcb-comp-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.dcb-summary-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.dcb-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 0.74rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dcb-pill.winner {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
}

.dcb-pill.winner .dcb-pill-val {
  font-weight: 800;
}

.dcb-pill.me {
  background: var(--color-primary-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-primary);
}

.dcb-pill-label {
  opacity: 0.85;
  font-weight: 600;
}

.dcb-chevron {
  font-size: 1rem;
  color: var(--color-text-muted);
  transition: transform 0.16s ease;
  flex-shrink: 0;
}

.dcb-chevron.rotated {
  transform: rotate(180deg);
  color: var(--color-primary);
}

/* Accordion body */
.dcb-comp-body {
  display: flex;
  flex-direction: column;
}

.dcb-comp-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px;
  background: var(--table-head-bg);
  border-bottom: 2px solid var(--table-head-border);
}

.dcb-col-heads {
  flex: 1;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 104px 112px 68px 22px;
  align-items: center;
  gap: 8px;
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--table-head-text);
}

.dcb-ch-event,
.dcb-ch-total {
  text-align: right;
}

.dcb-ch-trend {
  text-align: center;
}

.dcb-session-link {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-cyan);
  text-decoration: none;
  padding: 3px 6px;
  border-radius: 5px;
  white-space: nowrap;
  flex-shrink: 0;
}

.dcb-session-link:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
}

/* Manager rows */
.dcb-rows {
  display: flex;
  flex-direction: column;
}

.dcb-row-wrap {
  border-bottom: 1px solid var(--table-row-border);
}

.dcb-row-wrap:last-child {
  border-bottom: none;
}

.dcb-row-wrap:nth-child(even) > .dcb-manager-row {
  background: var(--table-zebra-bg);
}

.dcb-row-wrap.is-me > .dcb-manager-row {
  background: var(--color-primary-soft);
}

.dcb-row-wrap.is-winner > .dcb-manager-row {
  box-shadow: inset 3px 0 0 var(--color-success);
}

.dcb-manager-row {
  width: 100%;
  background: var(--color-surface);
  border: none;
  padding: 7px 14px;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 104px 112px 68px 22px;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: left;
  transition: background 0.12s ease;
}

.dcb-manager-row:hover {
  background: var(--table-hover-bg) !important;
}

.dcb-cell-pos {
  display: flex;
  align-items: center;
}

.dcb-rank-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.dcb-rank-badge.gold {
  color: #b45309;
  font-weight: 800;
}

.dcb-rank-badge.silver {
  color: var(--color-text-secondary);
  font-weight: 800;
}

.dcb-rank-badge.bronze {
  color: #9a3412;
  font-weight: 800;
}

:global(:root[data-theme="dark"]) .dcb-rank-badge.gold {
  color: #fbbf24;
}

:global(:root[data-theme="dark"]) .dcb-rank-badge.bronze {
  color: #fdba74;
}

.dcb-cell-player {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.dcb-avatar-wrap {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.dcb-avatar {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.dcb-avatar-fallback {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--color-primary);
}

.dcb-player-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dcb-player-name-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.dcb-player-name {
  font-size: 0.86rem;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dcb-me-tag {
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.64rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
}

.dcb-win-dot {
  font-size: 0.8rem;
  flex-shrink: 0;
}

.dcb-player-sub {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.dcb-mobile-secondary {
  display: none;
}

.dcb-cell-event,
.dcb-cell-total {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dcb-event-pts {
  display: inline-block;
  font-size: 0.86rem;
  font-weight: 700;
}

.dcb-cell-event.is-primary .dcb-event-pts {
  font-size: 0.92rem;
}

.dcb-event-pts.is-top {
  color: var(--color-success-text);
  font-weight: 800;
}

.dcb-event-pts.is-positive {
  color: var(--color-success);
}

.dcb-event-pts.is-zero {
  color: var(--color-text-muted);
  font-weight: 600;
}

.dcb-cell-total strong {
  font-size: 0.88rem;
  color: var(--color-text);
}

.dcb-cell-total.is-primary strong {
  font-size: 0.94rem;
  color: var(--color-primary);
}

.dcb-cum-rank-mini {
  margin-left: 5px;
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.dcb-cell-trend {
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.dcb-delta {
  font-size: 0.76rem;
  font-weight: 700;
}

.dcb-delta.up {
  color: var(--color-success-text);
}

.dcb-delta.down {
  color: var(--color-danger-text);
}

.dcb-delta.flat {
  color: var(--color-text-muted);
}

.dcb-mobile-metric {
  display: none;
}

.dcb-row-caret {
  text-align: center;
  color: var(--color-text-muted);
  font-size: 0.85rem;
  transition: transform 0.14s ease;
}

.dcb-row-caret.rotated {
  transform: rotate(180deg);
  color: var(--color-primary);
}

/* Expanded scorers inside manager row */
.dcb-scorers-panel {
  background: var(--color-surface-subtle);
  border-top: 1px dashed var(--color-border);
  padding: 10px 14px 12px 54px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dcb-no-scorers {
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.dcb-scorers-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 6px;
}

.dcb-scorer-chip {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-left: 3px solid var(--color-border-strong);
  border-radius: 6px;
  padding: 6px 9px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.78rem;
}

.dcb-scorer-chip.tier-podium {
  border-left-color: var(--color-success);
}

.dcb-scorer-chip.tier-top10 {
  border-left-color: #34d399;
}

.dcb-scorer-chip.tier-top30 {
  border-left-color: var(--color-primary);
}

.dcb-sc-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dcb-sc-name {
  font-weight: 700;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dcb-sc-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.dcb-sc-rank {
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.dcb-sc-dns {
  font-size: 0.68rem;
  color: var(--color-text-muted);
}

.dcb-sc-pts {
  font-weight: 800;
}

.dcb-sc-pts.pts-podium {
  color: var(--color-success-text);
}

.dcb-sc-pts.pts-top10 {
  color: var(--color-success);
}

.dcb-sc-pts.pts-top30 {
  color: var(--color-primary);
}

.dcb-sc-pts.pts-zero {
  color: var(--color-text-muted);
  font-weight: 600;
}

.dcb-scorers-footer {
  display: flex;
  justify-content: flex-end;
}

.dcb-player-history-btn {
  background: none;
  border: none;
  color: var(--color-primary);
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  padding: 2px 0;
}

.dcb-player-history-btn:hover {
  text-decoration: underline;
}

/* Tablet (Lenovo 11") */
@media (max-width: 960px) {
  .dcb-comp-trigger {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .dcb-comp-right {
    justify-content: space-between;
  }

  .dcb-summary-pills {
    justify-content: flex-start;
  }

  .dcb-col-heads,
  .dcb-manager-row {
    grid-template-columns: 38px minmax(0, 1fr) 86px 96px 56px 20px;
  }
}

/* Mobile (Samsung S24) */
@media (max-width: 640px) {
  .dcb-toolbar {
    padding: 14px 12px;
    gap: 12px;
  }

  .dcb-controls {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
  }

  .dcb-segmented {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dcb-seg-btn {
    padding: 9px 8px;
    font-size: 0.78rem;
    text-align: center;
  }

  .dcb-bulk-actions {
    width: 100%;
    justify-content: flex-end;
  }

  .dcb-comp-trigger {
    padding: 12px;
  }

  .dcb-comp-place {
    font-size: 0.9rem;
  }

  .dcb-pill {
    font-size: 0.7rem;
    padding: 3px 8px;
  }

  .dcb-comp-subbar {
    padding: 8px 12px;
    justify-content: flex-end;
  }

  .dcb-col-heads {
    display: none;
  }

  .dcb-manager-row {
    padding: 10px 12px;
    grid-template-columns: 32px minmax(0, 1fr) auto 16px;
    gap: 8px;
  }

  .dcb-cell-event,
  .dcb-cell-total,
  .dcb-cell-trend {
    display: none;
  }

  .dcb-mobile-secondary {
    display: inline;
  }

  .dcb-mobile-metric {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 1px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .dcb-mob-pts {
    font-size: 0.95rem;
    font-weight: 800;
  }

  .dcb-mob-pts.is-top {
    color: var(--color-success-text);
  }

  .dcb-mob-pts.is-positive {
    color: var(--color-success);
  }

  .dcb-mob-pts.is-zero {
    color: var(--color-text-muted);
  }

  .dcb-mob-pts.is-cum {
    color: var(--color-primary);
  }

  .dcb-mob-unit {
    font-size: 0.66rem;
    color: var(--color-text-muted);
    font-weight: 700;
  }

  .dcb-scorers-panel {
    padding: 10px 12px;
  }

  .dcb-scorers-grid {
    grid-template-columns: 1fr;
  }
}
</style>
