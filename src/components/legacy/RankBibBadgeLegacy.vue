<!-- Backup 1:1 komponentu RankBibBadge.vue sprzed redesignu (Etap 2) -->
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/i18n'

const props = defineProps<{
  rank: number
}>()

const { t } = useI18n()

const isLeader = computed(() => Number(props.rank) === 1)

const bibTitle = computed(() =>
  isLeader.value
    ? t('common.leaderBibTitle')
    : t('common.positionBibTitle', { rank: props.rank }),
)
</script>

<template>
  <span
    class="rank-bib-badge tabular-nums"
    :class="{ 'is-leader': isLeader }"
    :title="bibTitle"
    :aria-label="bibTitle"
  >
    <span class="bib-notch" aria-hidden="true"></span>
    <span class="bib-num">{{ rank }}</span>
  </span>
</template>

<style scoped>
.rank-bib-badge {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 26px;
  padding: 2px 6px 0;
  border-radius: 5px 5px 7px 7px;
  background: #f8fafc;
  color: #0f172a;
  border: 1.5px solid #cbd5e1;
  font-size: 0.78rem;
  font-weight: 900;
  line-height: 1;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.12);
  user-select: none;
}

.bib-notch {
  position: absolute;
  top: -1px;
  left: 50%;
  transform: translateX(-50%);
  width: 10px;
  height: 4px;
  border-radius: 0 0 6px 6px;
  background: var(--color-surface);
  border-left: 1px solid #cbd5e1;
  border-right: 1px solid #cbd5e1;
  border-bottom: 1px solid #cbd5e1;
}

.rank-bib-badge.is-leader {
  background: linear-gradient(180deg, #fde047 0%, #eab308 100%);
  color: #0f172a;
  border-color: #ca8a04;
  box-shadow: 0 2px 8px rgba(234, 179, 8, 0.38);
}

.rank-bib-badge.is-leader .bib-notch {
  border-color: #ca8a04;
}

:root[data-theme='dark'] .rank-bib-badge:not(.is-leader) {
  background: #e2e8f0;
  color: #0f172a;
  border-color: #94a3b8;
}

:root[data-theme='dark'] .rank-bib-badge:not(.is-leader) .bib-notch {
  border-color: #94a3b8;
}
</style>
