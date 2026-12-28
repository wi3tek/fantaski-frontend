<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    label: string
    value: string | number
    delta?: string | number | null
    deltaDirection?: 'up' | 'down' | 'flat'
    variant?: 'default' | 'hero'
  }>(),
  {
    delta: null,
    deltaDirection: undefined,
    variant: 'default',
  }
)

const resolvedDirection = computed<'up' | 'down' | 'flat'>(() => {
  if (props.deltaDirection) return props.deltaDirection
  if (props.delta === null || props.delta === undefined || props.delta === '') return 'flat'
  if (typeof props.delta === 'number') {
    if (props.delta > 0) return 'up'
    if (props.delta < 0) return 'down'
    return 'flat'
  }
  const trimmed = String(props.delta).trim()
  if (trimmed.startsWith('+') || trimmed.startsWith('↑')) return 'up'
  if (trimmed.startsWith('-') || trimmed.startsWith('↓')) return 'down'
  return 'flat'
})

const deltaDisplay = computed(() => {
  if (props.delta === null || props.delta === undefined || props.delta === '') return ''
  const str = String(props.delta).trim()
  if (str.startsWith('↑') || str.startsWith('↓')) return str
  if (resolvedDirection.value === 'up') return `↑ ${str}`
  if (resolvedDirection.value === 'down') return `↓ ${str}`
  return str
})
</script>

<template>
  <div class="stat-card" :class="`variant-${variant}`">
    <span class="stat-label">{{ label }}</span>
    <div class="stat-value-row">
      <span class="stat-value tabular-nums">{{ value }}</span>
      <span
        v-if="deltaDisplay"
        class="stat-delta tabular-nums"
        :class="`delta-${resolvedDirection}`"
      >
        {{ deltaDisplay }}
      </span>
    </div>
    <div v-if="$slots.footer" class="stat-footer">
      <slot name="footer" />
    </div>
  </div>
</template>

<style scoped>
.stat-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px 16px;
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  box-shadow: var(--shadow-card);
  min-width: 0;
}

.stat-card.variant-hero {
  background: rgba(255, 255, 255, 0.06);
  border-color: var(--color-hero-border);
  box-shadow: none;
  color: var(--color-hero-text);
}

.stat-label {
  font-size: 0.68rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
  line-height: 1.2;
}

.variant-hero .stat-label {
  color: var(--color-hero-muted);
}

.stat-value-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.stat-value {
  font-size: clamp(1.25rem, 2.2vw, 1.65rem);
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
  color: var(--color-text);
  font-variant-numeric: tabular-nums lining-nums;
}

.variant-hero .stat-value {
  color: var(--color-hero-text);
}

.stat-delta {
  font-size: 0.78rem;
  font-weight: 700;
  line-height: 1;
  padding: 2px 6px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums lining-nums;
}

.delta-up {
  color: var(--color-success);
  background: rgba(22, 163, 74, 0.12);
}

.delta-down {
  color: var(--color-danger);
  background: rgba(220, 38, 38, 0.12);
}

.delta-flat {
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
}

.variant-hero .delta-up {
  color: #4ade80;
  background: rgba(34, 197, 94, 0.18);
}

.variant-hero .delta-down {
  color: #fda4af;
  background: rgba(244, 63, 94, 0.2);
}

.variant-hero .delta-flat {
  color: var(--color-hero-muted);
  background: rgba(148, 163, 184, 0.14);
}

.stat-footer {
  margin-top: 2px;
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

.variant-hero .stat-footer {
  color: var(--color-hero-muted);
}
</style>
