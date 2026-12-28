<script setup lang="ts">
import { computed } from 'vue'

export interface FormStripItem {
  rank: number | string | null
  label?: string
  date?: string
  categoryCode?: string
}

const WC_TIER_CODES = new Set(['WC', 'OWG', 'WSC', 'SFWC'])

const CATEGORY_SHORT_LABEL: Record<string, string> = {
  COC: 'PK',
  FC: 'FC',
  GP: 'LGP',
}

const CATEGORY_FULL_LABEL: Record<string, string> = {
  WC: 'Puchar Świata (WC)',
  OWG: 'Igrzyska Olimpijskie (OWG)',
  WSC: 'Mistrzostwa Świata (WSC)',
  SFWC: 'MŚ w Lotach (SFWC)',
  COC: 'Puchar Kontynentalny (COC)',
  FC: 'FIS Cup (FC)',
  GP: 'Letnie Grand Prix (GP)',
}

const normalizeCategory = (code?: string): string => (code || '').trim().toUpperCase()

const getCategoryTag = (code?: string): string => {
  const norm = normalizeCategory(code)
  if (!norm || WC_TIER_CODES.has(norm)) return ''
  return CATEGORY_SHORT_LABEL[norm] || norm
}

const props = withDefaults(
  defineProps<{
    items: FormStripItem[]
    max?: number
    nowrap?: boolean
  }>(),
  {
    max: 5,
    nowrap: true,
  }
)

const normalizeRank = (rank: number | string | null): number | null => {
  if (rank === null || rank === undefined || rank === '') return null
  if (typeof rank === 'number' && Number.isFinite(rank) && rank > 0) return rank
  const str = String(rank).trim()
  if (/^\d+$/.test(str)) {
    const parsed = Number.parseInt(str, 10)
    return parsed > 0 ? parsed : null
  }
  return null
}

const getTone = (rank: number | string | null): 'gold' | 'top10' | 'points' | 'danger' | 'muted' => {
  const num = normalizeRank(rank)
  if (num !== null) {
    if (num <= 3) return 'gold'
    if (num <= 10) return 'top10'
    if (num <= 30) return 'points'
    return 'muted'
  }
  const upper = String(rank ?? '').trim().toUpperCase()
  if (upper === 'DSQ' || upper === 'DQ' || upper === 'DNF' || upper === 'NPS') {
    return 'danger'
  }
  return 'muted'
}

const getDisplayText = (rank: number | string | null): string => {
  if (rank === null || rank === undefined || rank === '') return '–'
  const upper = String(rank).trim().toUpperCase()
  if (upper === 'DSQ' || upper === 'DQ') return 'DSQ'
  if (upper === 'DNS') return 'DNS'
  if (upper === 'NQ' || upper === 'DNQ') return 'NQ'
  return String(rank).trim()
}

const getTooltip = (item: FormStripItem): string => {
  const parts: string[] = []
  if (item.label) parts.push(item.label)
  if (item.date) parts.push(item.date)
  const normCat = normalizeCategory(item.categoryCode)
  if (normCat) {
    parts.push(CATEGORY_FULL_LABEL[normCat] || normCat)
  }
  const val = getDisplayText(item.rank)
  const rankText = normalizeRank(item.rank) !== null ? `#${val}` : val
  return parts.length > 0 ? `${parts.join(' · ')} — ${rankText}` : rankText
}

const visibleItems = computed(() =>
  (props.items || []).slice(0, props.max).map((item, idx) => ({
    key: `${idx}-${item.date ?? ''}-${item.categoryCode ?? ''}-${item.rank ?? 'null'}`,
    text: getDisplayText(item.rank),
    tone: getTone(item.rank),
    catTag: getCategoryTag(item.categoryCode),
    catClass: normalizeCategory(item.categoryCode).toLowerCase(),
    title: getTooltip(item),
  }))
)
</script>

<template>
  <div class="form-strip" :class="{ 'is-nowrap': props.nowrap }" role="list">
    <span
      v-for="pill in visibleItems"
      :key="pill.key"
      class="form-item-col"
      :title="pill.title"
      role="listitem"
    >
      <span class="form-pill tabular-nums" :class="`tone-${pill.tone}`">
        {{ pill.text }}
      </span>
      <span
        v-if="pill.catTag"
        class="form-cat-tag"
        :class="`cat-${pill.catClass}`"
      >
        {{ pill.catTag }}
      </span>
    </span>
  </div>
</template>

<style scoped>
.form-strip {
  display: inline-flex;
  align-items: flex-start;
  gap: 4px;
  flex-wrap: wrap;
}

.form-strip.is-nowrap {
  flex-wrap: nowrap;
  white-space: nowrap;
}

.form-item-col {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  cursor: default;
  user-select: none;
}

.form-cat-tag {
  font-size: 0.56rem;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.02em;
  color: var(--color-text-muted);
  text-transform: uppercase;
}

.form-cat-tag.cat-coc {
  color: #b45309;
}

.form-cat-tag.cat-fc {
  color: #6d28d9;
}

.form-cat-tag.cat-gp {
  color: #047857;
}

:global(:root[data-theme="dark"]) .form-cat-tag.cat-coc {
  color: #fbbf24;
}

:global(:root[data-theme="dark"]) .form-cat-tag.cat-fc {
  color: #c4b5fd;
}

:global(:root[data-theme="dark"]) .form-cat-tag.cat-gp {
  color: #6ee7b7;
}

.form-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 22px;
  padding: 0 5px;
  border-radius: 6px;
  font-size: 0.72rem;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.01em;
  border: 1px solid transparent;
  cursor: default;
  user-select: none;
  font-variant-numeric: tabular-nums lining-nums;
}

.tone-gold {
  background: rgba(217, 119, 6, 0.14);
  color: #b45309;
  border-color: rgba(217, 119, 6, 0.3);
}

.tone-top10 {
  background: var(--color-primary-soft);
  color: var(--color-primary-hover);
  border-color: rgba(2, 132, 199, 0.25);
}

.tone-points {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border-color: var(--color-border);
}

.tone-danger {
  background: rgba(220, 38, 38, 0.12);
  color: var(--color-danger);
  border-color: rgba(220, 38, 38, 0.25);
}

.tone-muted {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border-color: var(--color-border-subtle);
}

:global(:root[data-theme="dark"]) .tone-gold {
  background: rgba(245, 158, 11, 0.2);
  color: #fbbf24;
  border-color: rgba(245, 158, 11, 0.35);
}

:global(:root[data-theme="dark"]) .tone-top10 {
  background: rgba(56, 189, 248, 0.16);
  color: #7dd3fc;
  border-color: rgba(56, 189, 248, 0.3);
}

:global(:root[data-theme="dark"]) .tone-danger {
  background: rgba(244, 63, 94, 0.18);
  color: #fda4af;
  border-color: rgba(244, 63, 94, 0.35);
}
</style>
