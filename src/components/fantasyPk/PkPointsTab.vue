<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api } from '@/api/client'
import { useI18n } from '@/i18n'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import PkHillArena from './PkHillArena.vue'
import {
  formatShortSurname,
  type PkClubAutoSub,
  type PkClubSnapshotResponse,
  type PkGameweek,
  type PkMarketAthlete,
} from './types'

const props = defineProps<{
  clubId: string | null
  hasClub: boolean
  gameweeks: PkGameweek[]
  isActive: boolean
}>()

const { t, formatLocaleDate } = useI18n()

const isLoading = ref(false)
const loadError = ref('')
const snapshotData = ref<PkClubSnapshotResponse | null>(null)
const selectedGwId = ref<string>('')

const gwOptions = computed<AppSelectOption[]>(() =>
  (snapshotData.value?.available_gameweeks || []).map((gw) => ({
    value: gw.id,
    label: `${gw.place} (${formatLocaleDate(gw.start_date)})`,
  })),
)

const loadSnapshot = async (gwId?: string) => {
  if (!props.hasClub || !props.clubId) {
    snapshotData.value = null
    return
  }
  isLoading.value = true
  loadError.value = ''
  try {
    const query = gwId ? `?gameweek_id=${encodeURIComponent(gwId)}` : ''
    const res = await api.get<PkClubSnapshotResponse>(
      `/fantasy-pk/clubs/${encodeURIComponent(props.clubId)}/snapshot${query}`,
    )
    snapshotData.value = res
    selectedGwId.value = res.gameweek?.id || ''
  } catch (e: any) {
    loadError.value = e?.message || t('fantasyPk.snapshotLoadErr')
  } finally {
    isLoading.value = false
  }
}

watch(
  () => [props.isActive, props.clubId, props.hasClub] as const,
  ([active, cId, has]) => {
    if (active && has && cId) {
      loadSnapshot(selectedGwId.value || undefined)
    }
  },
  { immediate: true },
)

const toArenaAthlete = (p: {
  fis_code: number
  full_name: string
  country_code: string
  price: number
  gw_points?: number
}): PkMarketAthlete & { gw_points?: number } => ({
  fis_code: p.fis_code,
  full_name: p.full_name,
  country_code: p.country_code,
  price: p.price,
  previous_price: p.price,
  price_delta: 0,
  gw_points: p.gw_points ?? 0,
})

const arenaStarters = computed(() =>
  (snapshotData.value?.snapshot?.starters || []).map(toArenaAthlete),
)

const arenaBench = computed(() =>
  (snapshotData.value?.snapshot?.bench || []).map(toArenaAthlete),
)

const gwPointsByFis = computed<Record<number, number>>(() => {
  const map: Record<number, number> = {}
  const snap = snapshotData.value?.snapshot
  if (!snap) return map
  for (const p of [...snap.starters, ...snap.bench]) {
    map[p.fis_code] = Number(p.gw_points ?? 0)
  }
  return map
})

const autoSubsList = computed<PkClubAutoSub[]>(() => snapshotData.value?.score?.auto_subs || [])

const nameByFis = computed<Record<number, string>>(() => {
  const map: Record<number, string> = {}
  const snap = snapshotData.value?.snapshot
  if (!snap) return map
  for (const p of [...snap.starters, ...snap.bench]) {
    map[p.fis_code] = formatShortSurname(p.full_name)
  }
  return map
})

const transferPenalty = computed<number>(() => {
  if (snapshotData.value?.score?.transfer_penalty != null) {
    return Number(snapshotData.value.score.transfer_penalty || 0)
  }
  return Number(snapshotData.value?.snapshot?.transfer_penalty || 0)
})

const extraTransfersCount = computed<number>(() => {
  if (snapshotData.value?.score?.extra_transfers != null) {
    return Number(snapshotData.value.score.extra_transfers || 0)
  }
  return Number(snapshotData.value?.snapshot?.extra_transfers || 0)
})

const grossPoints = computed<number | null>(() => {
  const score = snapshotData.value?.score
  if (!score) return null
  if (score.gross_pts != null) return Number(score.gross_pts)
  return Number(score.final_pts || 0) + transferPenalty.value
})

const netPoints = computed<number | null>(() => {
  const score = snapshotData.value?.score
  if (!score) return null
  return Number(score.final_pts ?? 0)
})

const bonusLabel = computed<string>(() => {
  const b = snapshotData.value?.snapshot?.active_bonus
  if (b === 'FULL_SQUAD') return t('fantasyPk.bonusFullSquad')
  if (b === 'CAPTAIN') return t('fantasyPk.bonusCaptain')
  if (b === 'WILDCARD') return t('fantasyPk.bonusWildcard')
  return ''
})
</script>

<template>
  <div class="pk-points-wrap">
    <div v-if="!hasClub" class="points-empty-card">
      <AppIcon name="bar-chart" :size="24" />
      <h3>{{ t('fantasyPk.pointsNoClubTitle') }}</h3>
      <p>{{ t('fantasyPk.pointsNoClubDesc') }}</p>
    </div>

    <template v-else>
      <div class="points-toolbar pk-surface-card">
        <div class="pt-left">
          <div>
            <h2>{{ t('fantasyPk.tabPoints') }}</h2>
            <p class="pt-sub">{{ t('fantasyPk.pointsSubtitle') }}</p>
          </div>
        </div>

        <div v-if="gwOptions.length > 0" class="pt-gw-picker">
          <label for="pk-points-gw">{{ t('fantasyPk.snapshotGwLabel') }}</label>
          <AppSelect
            id="pk-points-gw"
            v-model="selectedGwId"
            size="sm"
            variant="subtle"
            inline
            :options="gwOptions"
            @change="loadSnapshot(selectedGwId)"
          />
          <span
            v-if="snapshotData?.snapshot?.active_bonus"
            class="pt-bonus-pill"
          >
            {{ bonusLabel }}
          </span>
        </div>
      </div>

      <div v-if="isLoading" class="points-state-box">
        {{ t('fantasyPk.loadingSnapshot') }}
      </div>
      <div v-else-if="loadError" class="inline-alert alert-err">
        {{ loadError }}
      </div>
      <div v-else-if="snapshotData && !snapshotData.has_snapshot" class="points-empty-card">
        <AppIcon name="clock" :size="22" />
        <p v-if="snapshotData.starts_from_gameweek && snapshotData.reason === 'club_joined_after_deadline'">
          {{
            t('fantasyPk.snapshotStartsFrom', {
              place: snapshotData.starts_from_gameweek.place,
              date: formatLocaleDate(snapshotData.starts_from_gameweek.start_date),
            })
          }}
        </p>
        <p v-else>
          {{
            snapshotData.reason === 'club_joined_after_deadline'
              ? t('fantasyPk.snapshotJoinedLater')
              : t('fantasyPk.pointsNoScoredGw')
          }}
        </p>
      </div>

      <template v-else-if="snapshotData?.has_snapshot && snapshotData.snapshot">
        <!-- GW HEADER + KPI SUMMARY -->
        <div class="points-summary-card pk-surface-card">
          <div v-if="snapshotData.gameweek" class="psc-gw-line">
            <div class="psc-gw-title">
              <CountryFlag
                v-if="snapshotData.gameweek.country"
                :code="snapshotData.gameweek.country"
                size="sm"
              />
              <strong>{{ snapshotData.gameweek.place }}</strong>
              <span class="psc-date">{{ formatLocaleDate(snapshotData.gameweek.start_date) }}</span>
            </div>
            <span
              class="psc-status-pill"
              :class="snapshotData.gameweek.status === 'SCORED' ? 'is-scored' : 'is-locked'"
            >
              {{
                snapshotData.gameweek.status === 'SCORED'
                  ? t('fantasyPk.pointsStatusScored')
                  : t('fantasyPk.pointsStatusLive')
              }}
            </span>
          </div>

          <div class="psc-kpi-grid tabular-nums">
            <div class="psc-kpi is-net">
              <span class="pkpi-lbl">{{ t('fantasyPk.pointsKpiNet') }}</span>
              <strong class="pkpi-val">
                {{ netPoints != null ? netPoints : '–' }}
              </strong>
            </div>

            <div class="psc-kpi">
              <span class="pkpi-lbl">{{ t('fantasyPk.pointsKpiGross') }}</span>
              <strong class="pkpi-val">
                {{ grossPoints != null ? grossPoints : '–' }}
              </strong>
            </div>

            <div class="psc-kpi" :class="{ 'is-penalty': transferPenalty > 0 }">
              <span class="pkpi-lbl">{{ t('fantasyPk.pointsKpiPenalty') }}</span>
              <strong class="pkpi-val">
                {{ transferPenalty > 0 ? `-${transferPenalty}` : '0' }}
              </strong>
            </div>

            <div class="psc-kpi">
              <span class="pkpi-lbl">{{ t('fantasyPk.pointsKpiAvg') }}</span>
              <strong class="pkpi-val">
                {{ snapshotData.gw_stats?.avg_pts != null ? snapshotData.gw_stats.avg_pts.toFixed(1) : '–' }}
              </strong>
            </div>

            <div class="psc-kpi">
              <span class="pkpi-lbl">{{ t('fantasyPk.pointsKpiRecord') }}</span>
              <strong class="pkpi-val">
                {{ snapshotData.gw_stats?.max_pts != null ? snapshotData.gw_stats.max_pts : '–' }}
              </strong>
            </div>
          </div>

          <div v-if="transferPenalty > 0" class="psc-penalty-banner">
            <AppIcon name="info" :size="15" />
            <span>
              {{
                t('fantasyPk.pointsPenaltyBanner', {
                  count: extraTransfersCount,
                  penalty: transferPenalty,
                })
              }}
            </span>
          </div>

          <div v-if="autoSubsList.length > 0" class="psc-autosubs-box">
            <span class="psb-title">{{ t('fantasyPk.pointsAutoSubsHeading') }}</span>
            <ul class="psb-list">
              <li v-for="sub in autoSubsList" :key="`${sub.in_fis}-${sub.out_fis}`" class="psb-item">
                <span class="psb-badge">🔄</span>
                <span>
                  {{
                    t('fantasyPk.pointsAutoSubInLine', {
                      inName: nameByFis[sub.in_fis] || sub.in_fis,
                      outName: nameByFis[sub.out_fis] || sub.out_fis,
                      pts: sub.pts,
                    })
                  }}
                </span>
              </li>
            </ul>
          </div>
        </div>

        <!-- ARENA READ-ONLY POINTS VIEW -->
        <div class="pk-surface-card">
          <PkHillArena
            :starters="arenaStarters"
            :bench="arenaBench"
            :captain-fis-code="snapshotData.snapshot.captain_fis_code"
            :active-bonus="snapshotData.snapshot.active_bonus"
            :is-locked="true"
            :start-list-found="false"
            :points-mode="true"
            :auto-subs="autoSubsList"
            :gw-points-by-fis="gwPointsByFis"
            :gw-place="snapshotData.gameweek?.place"
          />
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.pk-points-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pk-surface-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  padding: 14px 16px;
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.points-toolbar {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}

.pt-left h2 {
  margin: 0;
  font-size: 1.06rem;
  font-weight: 800;
  color: var(--color-text);
}

.pt-sub {
  margin: 2px 0 0;
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.pt-gw-picker {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pt-gw-picker label {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.pt-bonus-pill {
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: 0.72rem;
  font-weight: 800;
}

.points-empty-card,
.points-state-box {
  padding: 32px 18px;
  text-align: center;
  border-radius: 14px;
  background: var(--color-surface);
  border: 1px dashed var(--color-border-strong);
  color: var(--color-text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.points-empty-card h3 {
  margin: 0;
  font-size: 1rem;
  color: var(--color-text);
}

.points-empty-card p {
  margin: 0;
  font-size: 0.86rem;
  max-width: 440px;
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

.psc-gw-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.psc-gw-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.94rem;
}

.psc-date {
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.psc-status-pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 800;
}

.psc-status-pill.is-scored {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
}

.psc-status-pill.is-locked {
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
}

.psc-kpi-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.psc-kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 10px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.psc-kpi.is-net {
  background: var(--color-primary-soft);
  border-color: rgba(2, 132, 199, 0.35);
}

.psc-kpi.is-penalty {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
}

.pkpi-lbl {
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--color-text-muted);
}

.pkpi-val {
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--color-text);
}

.psc-kpi.is-penalty .pkpi-val {
  color: var(--color-danger-text);
}

.psc-penalty-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  border-radius: 9px;
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
  font-size: 0.8rem;
  font-weight: 700;
}

.psc-autosubs-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
}

.psb-title {
  font-size: 0.74rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-success-text);
}

.psb-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.psb-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-text);
}

@media (max-width: 767px) {
  .psc-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .psc-kpi.is-net {
    grid-column: 1 / -1;
  }

  .pk-surface-card {
    padding: 10px;
  }
}
</style>
