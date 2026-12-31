<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LiveSessionBoard from '@/components/LiveSessionBoard.vue'

type LiveCategory = 'WC' | 'COC'

const route = useRoute()
const router = useRouter()

const normalizeCategory = (raw: unknown): LiveCategory | null => {
  const up = String(raw || '').trim().toUpperCase()
  if (up === 'COC' || up === 'PK') return 'COC'
  if (up === 'WC') return 'WC'
  return null
}

const explicitCategory = computed<LiveCategory | null>(() => normalizeCategory(route.query.category))
const activeCategory = ref<LiveCategory>(explicitCategory.value || 'WC')
const hasExplicitCategory = computed(() => explicitCategory.value !== null)

const persistCategory = (cat: LiveCategory) => {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('fantaski_live_category', cat)
    }
  } catch {
    // ignore storage errors
  }
}

watch(
  explicitCategory,
  (nextCat) => {
    if (nextCat) {
      activeCategory.value = nextCat
      persistCategory(nextCat)
    }
  },
  { immediate: true },
)

const handleCategoryChange = (nextCat: LiveCategory) => {
  activeCategory.value = nextCat
  persistCategory(nextCat)
  if (normalizeCategory(route.query.category) !== nextCat) {
    router.replace({
      path: '/live',
      query: {
        ...route.query,
        category: nextCat,
      },
    })
  }
}
</script>

<template>
  <LiveSessionBoard
    :category="activeCategory"
    :has-explicit-category="hasExplicitCategory"
    @update:category="handleCategoryChange"
  />
</template>
