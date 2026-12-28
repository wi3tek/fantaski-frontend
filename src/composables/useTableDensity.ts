import { computed, ref } from 'vue'

export type TableDensity = 'comfortable' | 'compact'

const STORAGE_KEY = 'fantaski_table_density'

const getStoredDensity = (): TableDensity => {
  if (typeof window === 'undefined') return 'comfortable'
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === 'compact' || raw === 'comfortable') return raw
  } catch {
    // ignore storage errors
  }
  return 'comfortable'
}

const density = ref<TableDensity>(getStoredDensity())

export function useTableDensity() {
  const setDensity = (next: TableDensity) => {
    density.value = next
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next)
      } catch {
        // ignore storage errors
      }
    }
  }

  const isCompact = computed(() => density.value === 'compact')

  return {
    density,
    isCompact,
    setDensity,
  }
}
