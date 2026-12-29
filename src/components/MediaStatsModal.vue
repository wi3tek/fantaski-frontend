<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { api } from '@/api/client'
import { useI18n } from '@/i18n'
import SkiLoader from '@/components/SkiLoader.vue'

interface MediaStatsResponse {
  available: boolean
  doc_url?: string | null
  doc_type?: string | null
  lang?: string
  summary?: string
  highlights?: string[]
  source_mode?: 'ai' | 'raw' | 'unavailable' | 'none'
  cached?: boolean
}

const props = withDefaults(
  defineProps<{
    open: boolean
    sessionId: string | null
    place?: string | null
    fallbackDocUrl?: string | null
  }>(),
  {
    place: null,
    fallbackDocUrl: null,
  },
)

const emit = defineEmits<{
  (e: 'close'): void
}>()

const { t, locale } = useI18n()

const loading = ref(false)
const errorMsg = ref('')
const data = ref<MediaStatsResponse | null>(null)
const clientCache = new Map<string, MediaStatsResponse>()

const resolvedPdfUrl = computed(() => data.value?.doc_url || props.fallbackDocUrl || '')

const handleKeydown = (e: KeyboardEvent) => {
  if (props.open && e.key === 'Escape') {
    emit('close')
  }
}

const loadSummary = async () => {
  if (!props.open || !props.sessionId) return
  const lang = String(locale.value || 'pl').slice(0, 2)
  const key = `${props.sessionId}::${lang}`
  const hit = clientCache.get(key)
  if (hit) {
    data.value = hit
    errorMsg.value = ''
    loading.value = false
    return
  }

  loading.value = true
  errorMsg.value = ''
  data.value = null
  try {
    const res = await api.get<MediaStatsResponse>(
      `/stats/sessions/${encodeURIComponent(props.sessionId)}/media-stats?lang=${encodeURIComponent(lang)}`,
    )
    data.value = res
    if (res?.source_mode === 'ai') {
      clientCache.set(key, res)
    }
  } catch (e: any) {
    errorMsg.value = e?.message || t('mediaStats.errLoad')
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.open, props.sessionId, locale.value] as const,
  ([isOpen]) => {
    if (isOpen) {
      window.addEventListener('keydown', handleKeydown)
      loadSummary()
    } else {
      window.removeEventListener('keydown', handleKeydown)
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="ms-modal-backdrop" @click.self="emit('close')">
      <div
        class="ms-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="t('mediaStats.modalTitle')"
      >
        <div class="ms-modal-header">
          <div class="ms-title-wrap">
            <span class="ms-icon" aria-hidden="true">✨</span>
            <div>
              <h3>{{ t('mediaStats.modalTitle') }}</h3>
              <p v-if="place" class="ms-sub">{{ place }}</p>
            </div>
          </div>
          <button
            type="button"
            class="ms-close"
            :aria-label="t('common.close')"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>

        <div class="ms-body">
          <div v-if="loading" class="ms-state">
            <SkiLoader size="md" :text="t('mediaStats.loading')" />
          </div>

          <div v-else-if="errorMsg" class="ms-state ms-err">
            {{ errorMsg }}
          </div>

          <template v-else-if="data">
            <p v-if="data.summary" class="ms-summary">{{ data.summary }}</p>

            <ul v-if="data.highlights && data.highlights.length > 0" class="ms-list">
              <li v-for="(item, idx) in data.highlights" :key="idx">
                {{ item }}
              </li>
            </ul>

            <p v-else class="ms-empty">{{ t('mediaStats.empty') }}</p>

            <div class="ms-source-note">
              <span>
                {{
                  data.source_mode === 'ai'
                    ? t('mediaStats.aiCachedNote')
                    : t('mediaStats.rawFallbackNote')
                }}
              </span>
            </div>
          </template>
        </div>

        <div class="ms-footer">
          <a
            v-if="resolvedPdfUrl"
            :href="resolvedPdfUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="ms-pdf-link"
          >
            📄 {{ t('mediaStats.openSourcePdf') }} ↗
          </a>
          <button type="button" class="ms-done-btn" @click="emit('close')">
            {{ t('common.close') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ms-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10620;
  background: rgba(8, 13, 24, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.ms-modal {
  width: min(640px, 100%);
  max-height: 88vh;
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ms-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
}

.ms-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ms-icon {
  font-size: 1.25rem;
  line-height: 1;
}

.ms-title-wrap h3 {
  margin: 0;
  font-size: 1.02rem;
  font-weight: 800;
}

.ms-sub {
  margin: 2px 0 0;
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.ms-close {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm);
  font-weight: 700;
  cursor: pointer;
}

.ms-body {
  padding: 16px 18px;
  overflow-y: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ms-state {
  padding: 28px 12px;
  text-align: center;
  color: var(--color-text-muted);
  display: flex;
  justify-content: center;
}

.ms-err {
  color: var(--color-danger-text);
}

.ms-summary {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--color-primary-soft);
  border: 1px solid var(--color-border-subtle);
  color: var(--color-text);
  font-size: 0.88rem;
  line-height: 1.5;
  font-weight: 600;
}

.ms-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ms-list li {
  font-size: 0.86rem;
  line-height: 1.5;
  color: var(--color-text-secondary);
}

.ms-empty {
  margin: 0;
  font-size: 0.86rem;
  color: var(--color-text-muted);
}

.ms-source-note {
  font-size: 0.74rem;
  color: var(--color-text-muted);
  padding-top: 6px;
  border-top: 1px solid var(--color-border-subtle);
}

.ms-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 18px;
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
}

.ms-pdf-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-primary);
  font-size: 0.82rem;
  font-weight: 700;
  text-decoration: none;
}

.ms-pdf-link:hover {
  border-color: var(--color-primary);
}

.ms-done-btn {
  padding: 7px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
}

@media (max-width: 640px) {
  .ms-modal-backdrop {
    padding: 0;
    align-items: stretch;
  }
  .ms-modal {
    width: 100%;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    border: none;
  }
}
</style>
