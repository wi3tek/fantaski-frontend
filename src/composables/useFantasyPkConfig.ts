import { computed, ref } from 'vue'
import { api } from '@/api/client'
import type { PkConfig } from '@/components/fantasyPk/types'

const configRef = ref<PkConfig>({ enabled: false })
const loadedRef = ref(false)
let inflightPromise: Promise<PkConfig> | null = null

export async function ensureFantasyPkConfig(force = false): Promise<PkConfig> {
  if (loadedRef.value && !force) {
    return configRef.value
  }
  if (inflightPromise && !force) {
    return inflightPromise
  }

  inflightPromise = api
    .get<PkConfig>('/fantasy-pk/config')
    .then((res) => {
      if (res && typeof res.enabled === 'boolean') {
        configRef.value = res
      } else {
        configRef.value = { enabled: false }
      }
      loadedRef.value = true
      return configRef.value
    })
    .catch(() => {
      configRef.value = { enabled: false }
      loadedRef.value = true
      return configRef.value
    })
    .finally(() => {
      inflightPromise = null
    })

  return inflightPromise
}

export function useFantasyPkConfig() {
  return {
    config: computed(() => configRef.value),
    isEnabled: computed(() => Boolean(configRef.value?.enabled)),
    isLoaded: computed(() => loadedRef.value),
    ensureFantasyPkConfig,
  }
}
