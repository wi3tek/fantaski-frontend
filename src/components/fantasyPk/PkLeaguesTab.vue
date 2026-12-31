<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from '@/i18n'
import { api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import RankBibBadge from '@/components/RankBibBadge.vue'
import {
  fmtPkPrice,
  type PkBonusKey,
  type PkClubSnapshotResponse,
  type PkGameweek,
  type PkLeague,
  type PkLeaguesResponse,
  type PkStandingsResponse,
} from './types'

const props = defineProps<{
  standings: PkStandingsResponse | null
  leaguesData: PkLeaguesResponse | null
  currentUserId: string
  hasClub: boolean
  nextGameweek?: PkGameweek | null
  isLoading: boolean
}>()

const emit = defineEmits<{
  (e: 'refresh'): void
}>()

const { t, formatLocaleDate } = useI18n()

const newLeagueName = ref('')
const joinCode = ref('')
const actionError = ref('')
const actionSuccess = ref('')
const isSubmitting = ref(false)
const copiedLeagueId = ref<string | null>(null)
let copyTimer: ReturnType<typeof setTimeout> | null = null

// Opponent snapshot modal state
const isSnapshotOpen = ref(false)
const isSnapshotLoading = ref(false)
const snapshotError = ref('')
const snapshotData = ref<PkClubSnapshotResponse | null>(null)

const snapshotGwOptions = computed<AppSelectOption[]>(() =>
  (snapshotData.value?.available_gameweeks || []).map((gw) => ({
    value: gw.id,
    label: `${gw.place} (${formatLocaleDate(gw.start_date)})`,
  })),
)
const selectedSnapshotGwId = ref<string>('')
const activeSnapshotClubId = ref<string>('')

const openClubSnapshot = async (clubId: string, gwId?: string) => {
  if (!clubId) return
  activeSnapshotClubId.value = clubId
  isSnapshotOpen.value = true
  isSnapshotLoading.value = true
  snapshotError.value = ''
  if (!gwId) {
    snapshotData.value = null
    selectedSnapshotGwId.value = ''
  }
  try {
    const query = gwId ? `?gameweek_id=${encodeURIComponent(gwId)}` : ''
    const res = await api.get<PkClubSnapshotResponse>(
      `/fantasy-pk/clubs/${encodeURIComponent(clubId)}/snapshot${query}`,
    )
    snapshotData.value = res
    selectedSnapshotGwId.value = res.gameweek?.id || ''
  } catch (e: any) {
    snapshotError.value = e?.message || t('fantasyPk.snapshotLoadErr')
  } finally {
    isSnapshotLoading.value = false
  }
}

const closeSnapshotModal = () => {
  isSnapshotOpen.value = false
}

const handleSnapshotKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && isSnapshotOpen.value) {
    closeSnapshotModal()
  }
}

const getBonusLabel = (bonus: PkBonusKey | null | undefined): string => {
  if (bonus === 'FULL_SQUAD') return t('fantasyPk.bonusFullSquad')
  if (bonus === 'CAPTAIN') return t('fantasyPk.bonusCaptain')
  if (bonus === 'WILDCARD') return t('fantasyPk.bonusWildcard')
  return ''
}

const isAutoSubIn = (fisCode: number): boolean => {
  const subs = snapshotData.value?.score?.auto_subs || []
  return subs.some((s) => s.in_fis === fisCode)
}

const isAutoSubOut = (fisCode: number): boolean => {
  const subs = snapshotData.value?.score?.auto_subs || []
  return subs.some((s) => s.out_fis === fisCode)
}

onMounted(() => {
  window.addEventListener('keydown', handleSnapshotKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleSnapshotKeydown)
  if (copyTimer) clearTimeout(copyTimer)
})

const clearMessages = () => {
  actionError.value = ''
  actionSuccess.value = ''
}

const createLeague = async () => {
  clearMessages()
  const name = newLeagueName.value.trim()
  if (name.length < 3 || name.length > 50) {
    actionError.value = t('fantasyPk.leagueNameLenErr')
    return
  }
  isSubmitting.value = true
  try {
    await api.post<PkLeague>('/fantasy-pk/leagues', { name })
    newLeagueName.value = ''
    actionSuccess.value = t('fantasyPk.leagueCreatedMsg')
    emit('refresh')
  } catch (e: any) {
    actionError.value = e?.message || t('fantasyPk.leagueActionErr')
  } finally {
    isSubmitting.value = false
  }
}

const joinLeague = async () => {
  clearMessages()
  const code = joinCode.value.trim().toUpperCase()
  if (code.length < 6 || code.length > 8) {
    actionError.value = t('fantasyPk.leagueCodeLenErr')
    return
  }
  isSubmitting.value = true
  try {
    await api.post<PkLeague>('/fantasy-pk/leagues/join', { invite_code: code })
    joinCode.value = ''
    actionSuccess.value = t('fantasyPk.leagueJoinedMsg')
    emit('refresh')
  } catch (e: any) {
    actionError.value = e?.message || t('fantasyPk.leagueActionErr')
  } finally {
    isSubmitting.value = false
  }
}

const copyInviteCode = async (league: PkLeague) => {
  try {
    await navigator.clipboard.writeText(league.invite_code)
  } catch {
    // Fallback
    const el = document.createElement('textarea')
    el.value = league.invite_code
    document.body.appendChild(el)
    el.select()
    try {
      document.execCommand('copy')
    } catch {
      // ignore
    }
    el.remove()
  }
  copiedLeagueId.value = league.id
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copiedLeagueId.value = null
  }, 2500)
}

const removeMember = async (league: PkLeague, userId: string) => {
  clearMessages()
  isSubmitting.value = true
  try {
    await api.delete(`/fantasy-pk/leagues/${encodeURIComponent(league.id)}/members/${encodeURIComponent(userId)}`)
    actionSuccess.value = t('fantasyPk.memberRemovedMsg')
    emit('refresh')
  } catch (e: any) {
    actionError.value = e?.message || t('fantasyPk.leagueActionErr')
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="pk-leagues-wrap">
    <!-- Feedback -->
    <div v-if="actionError" class="inline-alert alert-err">{{ actionError }}</div>
    <div v-if="actionSuccess" class="inline-alert alert-ok">{{ actionSuccess }}</div>

    <div class="leagues-grid">
      <!-- GENERAL STANDINGS -->
      <section class="pk-panel">
        <div class="panel-head">
          <div>
            <h3>{{ t('fantasyPk.generalStandingsTitle') }}</h3>
            <p class="panel-sub">{{ t('fantasyPk.tieBreakerHint') }}</p>
          </div>
          <span v-if="standings" class="count-pill tabular-nums">
            {{ standings.total_clubs }}
          </span>
        </div>

        <div v-if="standings?.my_standing" class="my-standing-strip">
          <span class="ms-rank tabular-nums">#{{ standings.my_standing.rank }}</span>
          <span class="ms-name">{{ standings.my_standing.club_name }}</span>
          <span class="ms-pts tabular-nums">{{ standings.my_standing.total_points }} {{ t('common.pts') }}</span>
        </div>

        <div v-if="isLoading" class="empty-box">{{ t('fantasyPk.loadingStandings') }}</div>
        <div v-else-if="!standings || standings.items.length === 0" class="empty-box">
          {{ t('fantasyPk.standingsEmpty') }}
        </div>
        <div v-else class="table-scroll sj-table-wrap">
          <table class="pk-table sj-table">
            <thead>
              <tr>
                <th class="rank-col">#</th>
                <th>{{ t('fantasyPk.colClub') }}</th>
                <th class="num-col">{{ t('fantasyPk.colBestGw') }}</th>
                <th class="num-col">{{ t('fantasyPk.colTotalPts') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in standings.items"
                :key="row.club_id"
                :class="{ 'row-me': row.user_id === currentUserId }"
              >
                <td class="rank-col tabular-nums">
                  <RankBibBadge :rank="row.rank" />
                </td>
                <td>
                  <div class="club-cell-row">
                    <div class="club-cell">
                      <button
                        type="button"
                        class="club-link-btn"
                        :title="t('fantasyPk.viewSquadTooltip')"
                        @click="openClubSnapshot(row.club_id)"
                      >
                        <strong>{{ row.club_name }}</strong>
                      </button>
                      <span class="owner-sub">{{ row.owner_name }}</span>
                    </div>
                    <button
                      type="button"
                      class="preview-eye-btn"
                      :title="t('fantasyPk.viewSquadTooltip')"
                      :aria-label="`${t('fantasyPk.viewSquadTooltip')}: ${row.club_name}`"
                      @click="openClubSnapshot(row.club_id)"
                    >
                      <AppIcon name="eye" :size="14" />
                    </button>
                  </div>
                </td>
                <td class="num-col tabular-nums text-muted">{{ row.best_gameweek_points }}</td>
                <td class="num-col tabular-nums pts-strong">{{ row.total_points }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- PRIVATE LEAGUES -->
      <section class="pk-panel">
        <div class="panel-head">
          <div>
            <h3>{{ t('fantasyPk.privateLeaguesTitle') }}</h3>
            <p class="panel-sub">
              {{
                t('fantasyPk.privateLeaguesLimitSub', {
                  used: leaguesData?.created_count ?? 0,
                  max: leaguesData?.max_created_leagues ?? 3,
                })
              }}
            </p>
          </div>
        </div>

        <div v-if="!hasClub" class="empty-box need-club-box">
          <AppIcon name="info" :size="16" />
          <span>{{ t('fantasyPk.createClubForLeagues') }}</span>
        </div>

        <div v-else class="league-forms-grid">
          <form class="league-form" @submit.prevent="createLeague">
            <label for="pk-create-league">{{ t('fantasyPk.createLeagueLabel') }}</label>
            <div class="lf-row">
              <input
                id="pk-create-league"
                v-model="newLeagueName"
                type="text"
                maxlength="50"
                class="lf-input"
                :placeholder="t('fantasyPk.createLeaguePh')"
                :disabled="isSubmitting || (leaguesData?.created_count ?? 0) >= (leaguesData?.max_created_leagues ?? 3)"
              />
              <button
                type="submit"
                class="lf-btn lf-btn-primary"
                :disabled="isSubmitting || (leaguesData?.created_count ?? 0) >= (leaguesData?.max_created_leagues ?? 3)"
              >
                {{ t('fantasyPk.createLeagueBtn') }}
              </button>
            </div>
          </form>

          <form class="league-form" @submit.prevent="joinLeague">
            <label for="pk-join-league">{{ t('fantasyPk.joinLeagueLabel') }}</label>
            <div class="lf-row">
              <input
                id="pk-join-league"
                v-model="joinCode"
                type="text"
                maxlength="8"
                class="lf-input code-input"
                :placeholder="t('fantasyPk.joinLeaguePh')"
                :disabled="isSubmitting"
              />
              <button type="submit" class="lf-btn lf-btn-ghost" :disabled="isSubmitting">
                {{ t('fantasyPk.joinLeagueBtn') }}
              </button>
            </div>
          </form>
        </div>

        <div v-if="!leaguesData || leaguesData.leagues.length === 0" class="empty-box">
          {{ t('fantasyPk.noPrivateLeagues') }}
        </div>

        <div v-else class="league-cards-list">
          <article v-for="lg in leaguesData.leagues" :key="lg.id" class="league-card">
            <div class="lc-head">
              <div>
                <h4>{{ lg.name }}</h4>
                <span class="lc-meta tabular-nums">
                  {{ t('fantasyPk.leagueMembersCount', { count: lg.members_count }) }}
                </span>
              </div>
              <button
                type="button"
                class="copy-code-btn tabular-nums"
                @click="copyInviteCode(lg)"
              >
                <span>{{ lg.invite_code }}</span>
                <span class="copy-label">
                  {{ copiedLeagueId === lg.id ? t('fantasyPk.copiedShort') : t('fantasyPk.copyShort') }}
                </span>
              </button>
            </div>

            <div class="table-scroll sj-table-wrap">
              <table class="pk-table compact sj-table density-compact">
                <thead>
                  <tr>
                    <th class="rank-col">#</th>
                    <th>{{ t('fantasyPk.colClub') }}</th>
                    <th class="num-col">{{ t('fantasyPk.colTotalPts') }}</th>
                    <th v-if="lg.creator_id === currentUserId" class="act-col"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="m in lg.members"
                    :key="m.user_id"
                    :class="{ 'row-me': m.user_id === currentUserId }"
                  >
                    <td class="rank-col tabular-nums">
                      <RankBibBadge :rank="m.rank" />
                    </td>
                    <td>
                      <div class="club-cell-row">
                        <div class="club-cell">
                          <button
                            v-if="m.club_id"
                            type="button"
                            class="club-link-btn"
                            :title="t('fantasyPk.viewSquadTooltip')"
                            @click="openClubSnapshot(m.club_id)"
                          >
                            <strong>{{ m.club_name }}</strong>
                          </button>
                          <strong v-else>{{ m.club_name }}</strong>
                          <span class="owner-sub">{{ m.owner_name }}</span>
                        </div>
                        <button
                          v-if="m.club_id"
                          type="button"
                          class="preview-eye-btn"
                          :title="t('fantasyPk.viewSquadTooltip')"
                          :aria-label="`${t('fantasyPk.viewSquadTooltip')}: ${m.club_name}`"
                          @click="openClubSnapshot(m.club_id)"
                        >
                          <AppIcon name="eye" :size="14" />
                        </button>
                      </div>
                    </td>
                    <td class="num-col tabular-nums pts-strong">{{ m.total_points }}</td>
                    <td v-if="lg.creator_id === currentUserId" class="act-col">
                      <button
                        v-if="m.user_id !== currentUserId"
                        type="button"
                        class="kick-btn"
                        :disabled="isSubmitting"
                        :title="t('fantasyPk.removeMemberBtn')"
                        @click="removeMember(lg, m.user_id)"
                      >
                        <AppIcon name="x" :size="14" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>
        </div>
      </section>
    </div>

    <!-- OPPONENT SNAPSHOT MODAL -->
    <Teleport to="body">
      <div
        v-if="isSnapshotOpen"
        class="pk-modal-backdrop"
        role="dialog"
        aria-modal="true"
        @click.self="closeSnapshotModal"
      >
        <div class="pk-modal-card">
          <div class="pm-head">
            <div class="pm-title-wrap">
              <h3>{{ snapshotData?.club_name || t('fantasyPk.snapshotModalTitle') }}</h3>
              <p v-if="snapshotData" class="pm-sub">
                {{ snapshotData.owner_name }} · {{ snapshotData.total_points }} {{ t('common.pts') }}
              </p>
            </div>
            <button
              type="button"
              class="pm-close-btn"
              :aria-label="t('fantasyPk.closeBtn')"
              @click="closeSnapshotModal"
            >
              <AppIcon name="x" :size="18" />
            </button>
          </div>

          <div v-if="isSnapshotLoading" class="pm-state-box">
            {{ t('fantasyPk.loadingSnapshot') }}
          </div>
          <div v-else-if="snapshotError" class="inline-alert alert-err">
            {{ snapshotError }}
          </div>
          <template v-else-if="snapshotData">
            <div
              v-if="snapshotData.available_gameweeks.length > 0"
              class="pm-gw-bar"
            >
              <div class="pm-gw-select-wrap">
                <label for="pk-snap-gw">{{ t('fantasyPk.snapshotGwLabel') }}</label>
                <AppSelect
                  id="pk-snap-gw"
                  v-model="selectedSnapshotGwId"
                  size="sm"
                  variant="subtle"
                  inline
                  class="pm-gw-select"
                  :title="t('fantasyPk.snapshotGwLabel')"
                  :options="snapshotGwOptions"
                  @change="openClubSnapshot(activeSnapshotClubId, selectedSnapshotGwId)"
                />
              </div>
              <span
                v-if="snapshotData.snapshot?.active_bonus"
                class="pm-bonus-pill"
              >
                {{ getBonusLabel(snapshotData.snapshot.active_bonus) }}
              </span>
            </div>

            <div v-if="!snapshotData.has_snapshot" class="pm-state-box">
              <template v-if="snapshotData.starts_from_gameweek && snapshotData.reason === 'club_joined_after_deadline'">
                {{
                  t('fantasyPk.snapshotStartsFrom', {
                    place: snapshotData.starts_from_gameweek.place,
                    date: formatLocaleDate(snapshotData.starts_from_gameweek.start_date),
                  })
                }}
              </template>
              <template v-else-if="snapshotData.reason === 'no_locked_gameweek' && (snapshotData.starts_from_gameweek || nextGameweek)">
                {{
                  t('fantasyPk.snapshotPendingFirstGw', {
                    place: (snapshotData.starts_from_gameweek || nextGameweek)!.place,
                    date: formatLocaleDate((snapshotData.starts_from_gameweek || nextGameweek)!.start_date),
                  })
                }}
              </template>
              <template v-else>
                {{
                  snapshotData.reason === 'club_joined_after_deadline'
                    ? t('fantasyPk.snapshotJoinedLater')
                    : t('fantasyPk.snapshotNoLockedGw')
                }}
              </template>
            </div>

            <template v-else-if="snapshotData.snapshot">
              <div v-if="snapshotData.score" class="pm-score-strip">
                <div class="pss-item">
                  <span>{{ t('fantasyPk.snapshotGwPts') }}</span>
                  <strong class="tabular-nums">{{ snapshotData.score.final_pts }} {{ t('common.pts') }}</strong>
                </div>
                <div class="pss-item">
                  <span>{{ t('fantasyPk.snapshotStartersRaw') }}</span>
                  <strong class="tabular-nums">{{ snapshotData.score.raw_starters_pts }} {{ t('common.pts') }}</strong>
                </div>
                <div v-if="snapshotData.score.auto_subs.length > 0" class="pss-item">
                  <span>{{ t('fantasyPk.snapshotAutoSubs') }}</span>
                  <strong class="tabular-nums">{{ snapshotData.score.auto_subs.length }}</strong>
                </div>
                <div v-if="snapshotData.score.transfer_penalty && snapshotData.score.transfer_penalty > 0" class="pss-item">
                  <span>{{ t('fantasyPk.snapshotTransferPenalty') }}</span>
                  <strong class="tabular-nums">-{{ snapshotData.score.transfer_penalty }} {{ t('common.pts') }}</strong>
                </div>
              </div>

              <div class="pm-squad-section">
                <h4>{{ t('fantasyPk.snapshotStartersTitle') }} (4)</h4>
                <ul class="pm-player-list">
                  <li
                    v-for="p in snapshotData.snapshot.starters"
                    :key="p.fis_code"
                    class="pm-player-row"
                    :class="{ 'is-sub-out': isAutoSubOut(p.fis_code) }"
                  >
                    <CountryFlag v-if="p.country_code" :code="p.country_code" size="xs" />
                    <span class="pm-p-name">{{ p.full_name }}</span>
                    <span
                      v-if="snapshotData.snapshot.captain_fis_code === p.fis_code"
                      class="pm-cap-badge"
                    >
                      {{ snapshotData.snapshot.active_bonus === 'CAPTAIN' ? '2×C' : 'C' }}
                    </span>
                    <span class="pm-p-price tabular-nums">{{ fmtPkPrice(p.price) }}</span>
                  </li>
                </ul>
              </div>

              <div class="pm-squad-section">
                <h4>{{ t('fantasyPk.snapshotBenchTitle') }} (4)</h4>
                <ul class="pm-player-list">
                  <li
                    v-for="(p, idx) in snapshotData.snapshot.bench"
                    :key="p.fis_code"
                    class="pm-player-row bench"
                    :class="{ 'is-sub-in': isAutoSubIn(p.fis_code) }"
                  >
                    <span class="pm-bench-idx tabular-nums">{{ idx + 1 }}</span>
                    <CountryFlag v-if="p.country_code" :code="p.country_code" size="xs" />
                    <span class="pm-p-name">{{ p.full_name }}</span>
                    <span v-if="isAutoSubIn(p.fis_code)" class="pm-subin-badge">IN</span>
                    <span class="pm-p-price tabular-nums">{{ fmtPkPrice(p.price) }}</span>
                  </li>
                </ul>
              </div>
            </template>
          </template>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.pk-leagues-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.inline-alert {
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

.leagues-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.pk-panel {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-shadow: var(--shadow-sm);
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.panel-head h3 {
  margin: 0;
  font-size: 1.02rem;
  font-weight: 800;
  color: var(--color-text);
}

.panel-sub {
  margin: 3px 0 0;
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.count-pill {
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-size: 0.76rem;
  font-weight: 800;
  color: var(--color-text-secondary);
}

.my-standing-strip {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--color-primary-soft);
  border: 1px solid rgba(2, 132, 199, 0.32);
  font-weight: 700;
}

.ms-rank {
  color: var(--color-primary-hover);
  font-weight: 900;
}

.ms-name {
  flex: 1;
  color: var(--color-text);
}

.ms-pts {
  color: var(--color-text);
  font-weight: 800;
}

.empty-box {
  padding: 20px 14px;
  text-align: center;
  border: 1px dashed var(--color-border-strong);
  border-radius: 10px;
  font-size: 0.84rem;
  color: var(--color-text-muted);
}

.need-club-box {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border-style: solid;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.league-forms-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.league-form {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.league-form label {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.lf-row {
  display: flex;
  gap: 8px;
}

.lf-input {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.84rem;
}

.code-input {
  text-transform: uppercase;
  letter-spacing: 0.08em;
  font-weight: 700;
}

.lf-btn {
  padding: 8px 14px;
  border-radius: 9px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  border: 1px solid transparent;
}

.lf-btn-primary {
  background: var(--color-primary);
  color: #ffffff;
}

.lf-btn-ghost {
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border-color: var(--color-border-strong);
}

.lf-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.league-cards-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.league-card {
  border: 1px solid var(--color-border);
  border-radius: 12px;
  padding: 12px;
  background: var(--color-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.lc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.lc-head h4 {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 800;
  color: var(--color-text);
}

.lc-meta {
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.copy-code-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid rgba(2, 132, 199, 0.35);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.8rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  cursor: pointer;
}

.copy-code-btn:hover {
  border-color: var(--color-primary);
}

.copy-label {
  font-size: 0.68rem;
  letter-spacing: 0;
  color: var(--color-primary);
  font-weight: 700;
}

.table-scroll {
  overflow-x: auto;
}

.pk-table {
  font-size: 0.83rem;
}

.rank-col {
  width: 38px;
  text-align: center;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.num-col {
  text-align: right;
  white-space: nowrap;
}

.act-col {
  width: 36px;
  text-align: center;
}

.pk-table tbody tr.row-me {
  background: var(--color-primary-soft) !important;
}

.club-cell-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.club-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.preview-eye-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: color 0.14s ease, border-color 0.14s ease, background-color 0.14s ease;
}

.preview-eye-btn:hover {
  color: var(--color-primary);
  border-color: rgba(2, 132, 199, 0.4);
  background: var(--color-primary-soft);
}

.owner-sub {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.pts-strong {
  font-weight: 800;
  color: var(--color-text);
}

.text-muted {
  color: var(--color-text-muted);
}

.kick-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid rgba(220, 38, 38, 0.25);
  background: rgba(220, 38, 38, 0.08);
  color: var(--color-danger);
  cursor: pointer;
}

.kick-btn:hover:not(:disabled) {
  background: rgba(220, 38, 38, 0.16);
}

@media (max-width: 900px) {
  .leagues-grid {
    grid-template-columns: 1fr;
  }
}

.club-link-btn {
  background: none;
  border: none;
  padding: 0;
  margin: 0;
  text-align: left;
  font: inherit;
  color: var(--color-primary-hover);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.club-link-btn:hover strong {
  text-decoration: underline;
}

/* Modal */
.pk-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(15, 23, 42, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.pk-modal-card {
  width: 100%;
  max-width: 500px;
  max-height: 88vh;
  overflow-y: auto;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 16px;
  padding: 18px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pm-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.pm-title-wrap h3 {
  margin: 0;
  font-size: 1.08rem;
  font-weight: 800;
  color: var(--color-text);
}

.pm-sub {
  margin: 3px 0 0;
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.pm-close-btn {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.pm-close-btn:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.pm-state-box {
  padding: 20px 14px;
  border-radius: 10px;
  border: 1px dashed var(--color-border-strong);
  text-align: center;
  font-size: 0.84rem;
  color: var(--color-text-muted);
}

.pm-gw-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.pm-gw-select-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pm-gw-select-wrap label {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.pm-gw-select {
  min-width: 140px;
}

.pm-bonus-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary-hover);
  font-size: 0.74rem;
  font-weight: 800;
}

.pm-score-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.pss-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pss-item span {
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

.pss-item strong {
  font-size: 0.9rem;
  color: var(--color-text);
}

.pm-squad-section h4 {
  margin: 0 0 8px;
  font-size: 0.78rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-secondary);
}

.pm-player-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pm-player-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  font-size: 0.84rem;
}

.pm-player-row.is-sub-in {
  border-color: rgba(34, 197, 94, 0.45);
  background: rgba(34, 197, 94, 0.08);
}

.pm-player-row.is-sub-out {
  opacity: 0.72;
}

.pm-bench-idx {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.7rem;
  font-weight: 800;
  color: var(--color-text-muted);
}

.pm-p-name {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pm-cap-badge {
  padding: 2px 6px;
  border-radius: 6px;
  background: #f59e0b;
  color: #0f172a;
  font-size: 0.7rem;
  font-weight: 900;
}

.pm-subin-badge {
  padding: 2px 6px;
  border-radius: 6px;
  background: rgba(34, 197, 94, 0.18);
  color: #15803d;
  font-size: 0.68rem;
  font-weight: 800;
}

:root[data-theme='dark'] .pm-subin-badge {
  color: #86efac;
}

.pm-p-price {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-text-muted);
}
</style>
