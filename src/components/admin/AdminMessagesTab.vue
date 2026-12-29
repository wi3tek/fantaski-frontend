<script setup lang="ts">
import { computed, onActivated, onMounted, ref, watch } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useNotifications } from '@/stores/notifications'
import { useI18n } from '@/i18n'
import { getAdminHeaders } from './adminShared'

const props = defineProps<{
  preferredUserId?: string
}>()

const emit = defineEmits<{
  (e: 'update:unreadCount', count: number): void
}>()

const { t, bcp47Locale } = useI18n()
const { lastDraftEvent } = useNotifications()

const supportThreads = ref<any[]>([])
const supportUnreadCount = ref(0)
const isLoadingSupportThreads = ref(false)
const selectedSupportUserId = ref<string | null>(null)
const adminReplyText = ref('')
const isSendingAdminReply = ref(false)
const adminReplyError = ref('')

const activeSupportThread = computed(
  () => supportThreads.value.find((th) => th.user_id === selectedSupportUserId.value) || null,
)

watch(supportUnreadCount, (val) => {
  emit('update:unreadCount', val)
})

const selectSupportThread = async (userId: string) => {
  selectedSupportUserId.value = userId
  adminReplyError.value = ''
  const target = supportThreads.value.find((th) => th.user_id === userId)
  if (target && target.unread_by_admin > 0) {
    try {
      await fetch(`${API_BASE_URL}/support/admin/threads/${encodeURIComponent(userId)}/read`, {
        method: 'POST',
        headers: getAdminHeaders(),
      })
      supportUnreadCount.value = Math.max(0, supportUnreadCount.value - target.unread_by_admin)
      target.unread_by_admin = 0
    } catch {
      // ignore
    }
  }
}

const loadSupportThreads = async (preferredUserId?: string) => {
  isLoadingSupportThreads.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/support/admin/threads`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      supportThreads.value = data.threads || []
      supportUnreadCount.value = Number(data.unread_count || 0)
      emit('update:unreadCount', supportUnreadCount.value)
      if (preferredUserId && supportThreads.value.some((th) => th.user_id === preferredUserId)) {
        await selectSupportThread(preferredUserId)
      } else if (!selectedSupportUserId.value && supportThreads.value.length > 0) {
        selectedSupportUserId.value = supportThreads.value[0].user_id
      }
    }
  } catch (e) {
    console.warn('Błąd ładowania wątków wiadomości:', e)
  } finally {
    isLoadingSupportThreads.value = false
  }
}

const sendAdminSupportReply = async () => {
  const uid = selectedSupportUserId.value
  const clean = adminReplyText.value.trim()
  if (!uid || !clean || isSendingAdminReply.value) return
  isSendingAdminReply.value = true
  adminReplyError.value = ''
  try {
    const res = await fetch(`${API_BASE_URL}/support/admin/threads/${encodeURIComponent(uid)}/reply`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ message: clean }),
    })
    const data = await res.json()
    if (!res.ok) {
      adminReplyError.value = data.detail || t('admin.errSendReply')
      return
    }
    const idx = supportThreads.value.findIndex((th) => th.user_id === uid)
    if (idx !== -1) {
      supportThreads.value[idx] = data
    } else {
      supportThreads.value.unshift(data)
    }
    adminReplyText.value = ''
  } catch (e: any) {
    adminReplyError.value = e?.message || t('admin.errBackendConn')
  } finally {
    isSendingAdminReply.value = false
  }
}

watch(
  () => props.preferredUserId,
  (uid) => {
    if (uid) {
      loadSupportThreads(uid)
    }
  },
)

watch(lastDraftEvent, (ev) => {
  if (ev && ev.event === 'notification') {
    loadSupportThreads(selectedSupportUserId.value || undefined)
  }
})

onMounted(() => {
  loadSupportThreads(props.preferredUserId || undefined)
})

onActivated(() => {
  loadSupportThreads(props.preferredUserId || selectedSupportUserId.value || undefined)
})
</script>

<template>
  <div class="tab-content">
    <div class="admin-card">
      <div class="admin-card-header flex-between">
        <div>
          <h3>{{ t('admin.msgTitle') }}</h3>
          <p class="subtitle">{{ t('admin.msgSub') }}</p>
        </div>
        <button
          type="button"
          class="btn-secondary"
          :disabled="isLoadingSupportThreads"
          @click="loadSupportThreads(selectedSupportUserId || undefined)"
        >
          {{ t('admin.msgRefresh') }}
        </button>
      </div>

      <div v-if="supportThreads.length === 0" class="empty-state">
        {{ t('admin.msgEmpty') }}
      </div>

      <div v-else class="admin-support-layout">
        <aside class="support-threads-sidebar">
          <button
            v-for="th in supportThreads"
            :key="th.user_id"
            type="button"
            class="support-thread-item"
            :class="{ active: selectedSupportUserId === th.user_id, unread: th.unread_by_admin > 0 }"
            @click="selectSupportThread(th.user_id)"
          >
            <div class="sti-top">
              <strong>{{ th.user_name }}</strong>
              <span v-if="th.unread_by_admin > 0" class="badge-counter">{{ th.unread_by_admin }}</span>
            </div>
            <span class="sti-email">{{ th.user_email }}</span>
            <span class="sti-preview">{{ th.last_message_preview }}</span>
          </button>
        </aside>

        <section class="support-thread-view" v-if="activeSupportThread">
          <div class="stv-header">
            <div>
              <strong>{{ activeSupportThread.user_name }}</strong>
              <span class="stv-email">{{ activeSupportThread.user_email }}</span>
            </div>
          </div>

          <div class="stv-messages">
            <div
              v-for="m in activeSupportThread.messages"
              :key="m.id"
              class="stv-bubble"
              :class="m.sender_role === 'ADMIN' ? 'bubble-adm' : 'bubble-usr'"
            >
              <div class="stv-meta">
                <strong>{{ m.sender_role === 'ADMIN' ? t('profile.msgSenderAdmin') : activeSupportThread.user_name }}</strong>
                <span>{{ m.created_at ? new Date(m.created_at).toLocaleString(bcp47Locale, { dateStyle: 'short', timeStyle: 'short' }) : '' }}</span>
              </div>
              <div v-if="m.context" class="stv-ctx">{{ m.context }}</div>
              <p class="stv-text">{{ m.text }}</p>
            </div>
          </div>

          <form @submit.prevent="sendAdminSupportReply" class="stv-reply-form">
            <textarea
              v-model="adminReplyText"
              rows="3"
              maxlength="1500"
              class="form-input"
              :placeholder="t('admin.msgPh')"
            ></textarea>
            <div v-if="adminReplyError" class="reply-error-msg">
              {{ adminReplyError }}
            </div>
            <button
              type="submit"
              class="btn-primary"
              :disabled="isSendingAdminReply || !adminReplyText.trim()"
            >
              {{ isSendingAdminReply ? t('admin.msgSending') : t('admin.msgSendBtn') }}
            </button>
          </form>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.admin-support-layout {
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr);
  gap: 16px;
  margin-top: 10px;
}

.support-threads-sidebar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 520px;
  overflow-y: auto;
}

.support-thread-item {
  width: 100%;
  box-sizing: border-box;
  text-align: left;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 3px;
  overflow: hidden;
  cursor: pointer;
}

.support-thread-item.active {
  background: var(--color-info-soft);
  border-color: var(--color-primary);
}

.support-thread-item.unread:not(.active) {
  background: var(--color-warning-soft);
  border-color: var(--color-warning);
}

.sti-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-width: 0;
  font-size: 0.88rem;
  color: var(--color-text);
}

.sti-email {
  display: block;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.sti-preview {
  display: block;
  width: 100%;
  min-width: 0;
  font-size: 0.78rem;
  color: var(--color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.support-thread-view {
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  padding: 14px;
  background: var(--color-surface);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.stv-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.stv-email {
  margin-left: 8px;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.stv-messages {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 360px;
  overflow-y: auto;
  padding: 10px;
  background: var(--color-surface-subtle);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-subtle);
}

.stv-bubble {
  max-width: 85%;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}

.bubble-usr {
  align-self: flex-start;
}

.bubble-adm {
  align-self: flex-end;
  background: var(--color-info-soft);
  border-color: var(--color-info-border);
}

.stv-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 0.73rem;
  color: var(--color-text-muted);
  margin-bottom: 4px;
}

.stv-ctx {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-info-text);
  margin-bottom: 4px;
}

.stv-text {
  margin: 0;
  font-size: 0.88rem;
  color: var(--color-text);
  white-space: pre-wrap;
  line-height: 1.4;
}

.stv-reply-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reply-error-msg {
  color: var(--color-danger-text);
  font-size: 0.84rem;
  font-weight: 600;
}

@media (max-width: 900px) {
  .admin-support-layout {
    grid-template-columns: 1fr;
  }
}
</style>
