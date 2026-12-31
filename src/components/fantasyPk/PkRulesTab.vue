<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/i18n'
import AppIcon from '@/components/AppIcon.vue'
import { PK_POINTS_TABLE, type PkConfig } from './types'

const props = defineProps<{
  config: PkConfig
}>()

const { t } = useI18n()

const deadlineBasis = computed(() =>
  String(props.config.deadline_basis || 'COMPETITION').toUpperCase() === 'QUA' ? 'QUA' : 'COMPETITION',
)

const deadlineOffsetMinutes = computed(() => {
  const val = Number(props.config.deadline_offset_minutes ?? 0)
  return Number.isFinite(val) && val > 0 ? val : 0
})

const deadlineSummaryPill = computed(() => {
  const basisLabel =
    deadlineBasis.value === 'QUA'
      ? t('fantasyPk.rulesDeadlineBasisQua')
      : t('fantasyPk.rulesDeadlineBasisComp')
  const offsetLabel =
    deadlineOffsetMinutes.value === 0
      ? t('fantasyPk.rulesDeadlineOffset0')
      : t('fantasyPk.rulesDeadlineOffsetMin', { min: deadlineOffsetMinutes.value })
  return `${basisLabel} · ${offsetLabel}`
})

const deadlineDetailText = computed(() => {
  const min = deadlineOffsetMinutes.value
  if (deadlineBasis.value === 'QUA') {
    return min === 0
      ? t('fantasyPk.rulesDeadlineDetailQua0')
      : t('fantasyPk.rulesDeadlineDetailQuaMin', { min })
  }
  return min === 0
    ? t('fantasyPk.rulesDeadlineDetailComp0')
    : t('fantasyPk.rulesDeadlineDetailCompMin', { min })
})

const transferPolicyRuleText = () => {
  const pol = props.config.transfer_policy || '2_no_bank'
  if (pol === '1_bank_2') return t('fantasyPk.policyDesc_1_bank_2')
  if (pol === '2_bank_3') return t('fantasyPk.policyDesc_2_bank_3')
  return t('fantasyPk.policyDesc_2_no_bank')
}
</script>

<template>
  <div class="pk-rules-wrap">
    <div class="rules-grid">
      <article class="rule-card">
        <div class="rc-head">
          <AppIcon name="users" :size="17" />
          <h3>{{ t('fantasyPk.rulesSquadTitle') }}</h3>
        </div>
        <p>{{ t('fantasyPk.rulesSquadDesc', { budget: (config.budget_start ?? 4.0).toFixed(1), max: config.max_per_country ?? 3 }) }}</p>
      </article>

      <article class="rule-card">
        <div class="rc-head">
          <AppIcon name="refresh" :size="17" />
          <h3>{{ t('fantasyPk.rulesAutoSubTitle') }}</h3>
        </div>
        <p>{{ t('fantasyPk.rulesAutoSubDesc') }}</p>
      </article>

      <article class="rule-card rule-card-wide">
        <div class="rc-head">
          <AppIcon name="sparkles" :size="17" />
          <h3>{{ t('fantasyPk.rulesBonusesTitle') }}</h3>
        </div>
        <ul class="rule-list rule-list-grid">
          <li>
            <strong>{{ t('fantasyPk.bonusFullSquad') }}</strong>
            ({{ config.bonus_limits?.FULL_SQUAD ?? 4 }}×) — {{ t('fantasyPk.bonusFullSquadDesc') }}
          </li>
          <li>
            <strong>{{ t('fantasyPk.bonusCaptain') }}</strong>
            ({{ config.bonus_limits?.CAPTAIN ?? 4 }}×) — {{ t('fantasyPk.bonusCaptainDesc') }}
          </li>
          <li>
            <strong>{{ t('fantasyPk.bonusWildcard') }}</strong>
            ({{ config.bonus_limits?.WILDCARD ?? 2 }}×) — {{ t('fantasyPk.bonusWildcardDesc') }}
          </li>
        </ul>
      </article>

      <article class="rule-card">
        <div class="rc-head">
          <AppIcon name="clock" :size="17" />
          <h3>{{ t('fantasyPk.rulesDeadlineTitle') }}</h3>
        </div>
        <div class="deadline-summary-badge">
          <span>{{ t('fantasyPk.rulesDeadlineActiveLabel') }}</span>
          <strong>{{ deadlineSummaryPill }}</strong>
        </div>
        <p>{{ deadlineDetailText }}</p>
        <p>{{ transferPolicyRuleText() }}</p>
        <p class="rule-penalty-note">
          {{
            (config.transfer_penalty_pts ?? 20) > 0
              ? t('fantasyPk.rulesTransferPenalty', { penalty: config.transfer_penalty_pts ?? 20 })
              : t('fantasyPk.rulesTransferPenaltyFree')
          }}
        </p>
      </article>

      <article class="rule-card">
        <div class="rc-head">
          <AppIcon name="trophy" :size="17" />
          <h3>{{ t('fantasyPk.rulesTieTitle') }}</h3>
        </div>
        <p>{{ t('fantasyPk.rulesTieDesc') }}</p>
      </article>
    </div>

    <article class="rule-card scoring-card">
      <div class="rc-head">
        <AppIcon name="bar-chart" :size="17" />
        <h3>{{ t('fantasyPk.rulesScoringTitle') }}</h3>
      </div>
      <div class="scoring-grid tabular-nums">
        <div v-for="(pts, idx) in PK_POINTS_TABLE" :key="idx" class="score-cell">
          <span class="sc-rank">#{{ idx + 1 }}</span>
          <strong class="sc-pts">{{ pts }}</strong>
        </div>
      </div>
    </article>
  </div>
</template>

<style scoped>
.pk-rules-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rules-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.rule-card-wide {
  grid-column: 1 / -1;
}

.rule-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: var(--shadow-sm);
}

.rc-head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-primary);
}

.rc-head h3 {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 800;
  color: var(--color-text);
}

.rule-card p {
  margin: 0;
  font-size: 0.84rem;
  line-height: 1.5;
  color: var(--color-text-secondary);
}

.rule-penalty-note {
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text) !important;
  font-weight: 600;
}

.deadline-summary-badge {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--color-primary-soft);
  border: 1px solid rgba(2, 132, 199, 0.28);
  font-size: 0.78rem;
  color: var(--color-text);
}

.deadline-summary-badge span {
  color: var(--color-text-secondary);
  font-weight: 600;
}

.deadline-summary-badge strong {
  color: var(--color-primary-hover);
  font-weight: 800;
}

.rule-list {
  margin: 0;
  padding-left: 18px;
  font-size: 0.82rem;
  line-height: 1.55;
  color: var(--color-text-secondary);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rule-list-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 18px;
}

.scoring-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(66px, 1fr));
  gap: 6px;
}

.score-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  font-size: 0.78rem;
}

.sc-rank {
  color: var(--color-text-muted);
  font-weight: 600;
}

.sc-pts {
  color: var(--color-text);
  font-weight: 800;
}

@media (max-width: 820px) {
  .rules-grid {
    grid-template-columns: 1fr;
  }

  .rule-list-grid {
    grid-template-columns: 1fr;
    gap: 5px;
  }
}
</style>
