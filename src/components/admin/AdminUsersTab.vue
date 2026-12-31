<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useI18n } from '@/i18n'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import { getAdminHeaders } from './adminShared'

const { t, bcp47Locale } = useI18n()

const roleSelectOptions = computed<AppSelectOption[]>(() => [
  { value: 'USER', label: t('auth.roleBasicFull') },
  { value: 'USER_PRO', label: t('auth.roleProFull') },
  { value: 'ADMIN', label: 'ADMIN' },
])

const usersList = ref<any[]>([])
const isLoadingUsers = ref(false)
const updatingUserId = ref<string | null>(null)
const userSuccessMessage = ref('')
const userErrorMessage = ref('')
const esmSeasonLeagueId = ref('')
const esmTeamDrafts = ref<Record<string, string>>({})
const savingEsmUserId = ref<string | null>(null)

const userSearchQuery = ref('')
const userRoleFilter = ref('ALL')

const filteredUsersList = computed(() => {
  return usersList.value.filter((u) => {
    if (userRoleFilter.value !== 'ALL') {
      if (userRoleFilter.value === 'USER') {
        if (u.role === 'ADMIN' || u.role === 'USER_PRO') return false
      } else if (u.role !== userRoleFilter.value) {
        return false
      }
    }
    const query = userSearchQuery.value.trim().toLowerCase()
    if (!query) return true
    const nameMatch = (u.name || '').toLowerCase().includes(query)
    const emailMatch = (u.email || '').toLowerCase().includes(query)
    const esmNameMatch = (u.esm_summary?.team_name || '').toLowerCase().includes(query)
    const esmIdMatch = (u.esm_summary?.team_id || '').toLowerCase().includes(query)
    return nameMatch || emailMatch || esmNameMatch || esmIdMatch
  })
})

const userRoleCounts = computed(() => {
  const counts = {
    ALL: usersList.value.length,
    ADMIN: 0,
    USER_PRO: 0,
    USER: 0,
  }
  usersList.value.forEach((u) => {
    if (u.role === 'ADMIN') counts.ADMIN++
    else if (u.role === 'USER_PRO') counts.USER_PRO++
    else counts.USER++
  })
  return counts
})

const clearUserFilters = () => {
  userSearchQuery.value = ''
  userRoleFilter.value = 'ALL'
}

const loadDefaultEsmLeague = async () => {
  if (esmSeasonLeagueId.value) return
  try {
    const res = await fetch(`${API_BASE_URL}/admin/config`, { headers: getAdminHeaders() })
    if (res.ok) {
      const data = await res.json()
      if (data.default_esm_league_id && !esmSeasonLeagueId.value) {
        esmSeasonLeagueId.value = String(data.default_esm_league_id)
      }
    }
  } catch {
    // ignore optional config error
  }
}

const loadUsers = async () => {
  isLoadingUsers.value = true
  userErrorMessage.value = ''
  try {
    const res = await fetch(`${API_BASE_URL}/auth/users`, { headers: getAdminHeaders() })
    if (!res.ok) throw new Error(t('admin.errFetchUsersStatus', { status: res.status }))
    const data = await res.json()
    usersList.value = data
    const drafts: Record<string, string> = {}
    for (const u of data) {
      drafts[u.id] = u.esm_summary?.team_id || ''
    }
    esmTeamDrafts.value = drafts
  } catch (e: any) {
    userErrorMessage.value = e.message || t('admin.errFetchUsers')
  } finally {
    isLoadingUsers.value = false
  }
}

const assignUserEsmTeam = async (targetUser: any) => {
  const rawTid = (esmTeamDrafts.value[targetUser.id] || '').trim()
  if (!rawTid) {
    userErrorMessage.value = t('admin.errEnterEsmTid', { email: targetUser.email })
    return
  }
  savingEsmUserId.value = targetUser.id
  userErrorMessage.value = ''
  userSuccessMessage.value = ''
  try {
    const res = await fetch(`${API_BASE_URL}/esm/admin/users/${targetUser.id}`, {
      method: 'PUT',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        team_id: rawTid,
        league_id: esmSeasonLeagueId.value.trim(),
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      throw new Error(data.detail || t('admin.errAssignEsm'))
    }
    targetUser.esm_summary = data.esm_summary
    esmTeamDrafts.value[targetUser.id] = data.esm_summary?.team_id || rawTid
    userSuccessMessage.value = data.message || t('admin.okSyncEsm', { email: targetUser.email })
    setTimeout(() => {
      userSuccessMessage.value = ''
    }, 4500)
  } catch (e: any) {
    userErrorMessage.value = e.message || t('admin.errAssignEsmGeneric')
  } finally {
    savingEsmUserId.value = null
  }
}

const unlinkUserEsmTeam = async (targetUser: any) => {
  if (!confirm(t('admin.confirmUnlinkEsm', { email: targetUser.email }))) return
  savingEsmUserId.value = targetUser.id
  userErrorMessage.value = ''
  userSuccessMessage.value = ''
  try {
    const res = await fetch(`${API_BASE_URL}/esm/admin/users/${targetUser.id}`, {
      method: 'DELETE',
      headers: getAdminHeaders(),
    })
    const data = await res.json()
    if (!res.ok) {
      throw new Error(data.detail || t('admin.errUnlinkEsm'))
    }
    targetUser.esm_summary = {
      connected: false,
      team_id: null,
      league_id: null,
      team_name: null,
    }
    esmTeamDrafts.value[targetUser.id] = ''
    userSuccessMessage.value = data.message || t('admin.okUnlinkEsm', { email: targetUser.email })
    setTimeout(() => {
      userSuccessMessage.value = ''
    }, 4000)
  } catch (e: any) {
    userErrorMessage.value = e.message || t('admin.errUnlinkEsm')
  } finally {
    savingEsmUserId.value = null
  }
}

const changeUserRole = async (targetUser: any, newRole: string) => {
  if (targetUser.role === newRole) return
  updatingUserId.value = targetUser.id
  userErrorMessage.value = ''
  userSuccessMessage.value = ''
  try {
    const res = await fetch(`${API_BASE_URL}/auth/users/${targetUser.id}/role`, {
      method: 'PUT',
      headers: getAdminHeaders(),
      body: JSON.stringify({ role: newRole }),
    })
    if (!res.ok) {
      const err = await res.json()
      throw new Error(err.detail || t('admin.errRoleUpdate'))
    }
    targetUser.role = newRole
    userSuccessMessage.value = t('admin.okRoleChanged', { email: targetUser.email, role: newRole })
    setTimeout(() => {
      userSuccessMessage.value = ''
    }, 4000)
  } catch (e: any) {
    userErrorMessage.value = e.message || t('admin.errRoleChange')
  } finally {
    updatingUserId.value = null
  }
}

onMounted(() => {
  loadDefaultEsmLeague()
  loadUsers()
})
</script>

<template>
  <div class="tab-content">
    <div class="admin-card">
      <div class="admin-card-header flex-between">
        <div>
          <h3>{{ t('admin.usersTitle') }}</h3>
          <p class="subtitle">{{ t('admin.usersSub') }}</p>
        </div>
        <button type="button" class="btn-secondary" @click="loadUsers" :disabled="isLoadingUsers">
          {{ t('admin.refreshList') }}
        </button>
      </div>

      <div v-if="userSuccessMessage" class="alert-success-box">
        ✅ {{ userSuccessMessage }}
      </div>
      <div v-if="userErrorMessage" class="alert-error-box">
        ❌ {{ userErrorMessage }}
      </div>

      <!-- PASEK WYSZUKIWANIA I FILTROWANIA UŻYTKOWNIKÓW -->
      <div class="users-toolbar">
        <div class="users-search-box">
          <span class="search-icon">🔍</span>
          <input
            v-model="userSearchQuery"
            type="text"
            class="form-input users-search-input"
            :placeholder="t('admin.usersSearchPh')"
          />
          <button
            v-if="userSearchQuery"
            type="button"
            class="btn-clear-search"
            @click="userSearchQuery = ''"
            :title="t('admin.clearSearchTitle')"
          >
            ✕
          </button>
        </div>

        <div class="users-filter-group">
          <div class="filter-role-pills">
            <button
              type="button"
              class="role-filter-pill"
              :class="{ active: userRoleFilter === 'ALL' }"
              @click="userRoleFilter = 'ALL'"
            >
              {{ t('admin.filterAll', { count: userRoleCounts.ALL }) }}
            </button>
            <button
              type="button"
              class="role-filter-pill pill-admin"
              :class="{ active: userRoleFilter === 'ADMIN' }"
              @click="userRoleFilter = 'ADMIN'"
            >
              {{ t('admin.filterAdmin', { count: userRoleCounts.ADMIN }) }}
            </button>
            <button
              type="button"
              class="role-filter-pill pill-pro"
              :class="{ active: userRoleFilter === 'USER_PRO' }"
              @click="userRoleFilter = 'USER_PRO'"
            >
              {{ t('admin.filterPro', { count: userRoleCounts.USER_PRO }) }}
            </button>
            <button
              type="button"
              class="role-filter-pill pill-user"
              :class="{ active: userRoleFilter === 'USER' }"
              @click="userRoleFilter = 'USER'"
            >
              {{ t('admin.filterFree', { count: userRoleCounts.USER }) }}
            </button>
          </div>

          <button
            v-if="userSearchQuery || userRoleFilter !== 'ALL'"
            type="button"
            class="btn-reset-filters"
            @click="clearUserFilters"
          >
            {{ t('admin.clearFilters') }}
          </button>
        </div>

        <div class="esm-season-bar">
          <label for="esmSeasonLeagueInput" class="esm-season-label">{{ t('admin.esmLeagueLabel') }}</label>
          <input
            id="esmSeasonLeagueInput"
            v-model="esmSeasonLeagueId"
            type="text"
            class="form-input esm-season-input"
            :placeholder="t('admin.esmLeaguePh')"
          />
        </div>
      </div>

      <div v-if="isLoadingUsers" class="loading-state">
        {{ t('admin.usersLoading') }}
      </div>

      <div v-else-if="usersList.length > 0">
        <div v-if="filteredUsersList.length > 0">
          <div class="table-summary-bar">
            <span>{{ t('admin.usersFoundSummary', { shown: filteredUsersList.length, total: usersList.length }) }}</span>
          </div>

          <!-- TABELA 5: UŻYTKOWNICY I ROLE -->
          <div class="sj-table-wrap desktop-users-only">
            <table class="sj-table admin-users-table">
              <thead>
                <tr>
                  <th>{{ t('admin.thUserEmail') }}</th>
                  <th class="sj-num">{{ t('admin.thReg') }}</th>
                  <th class="sj-num">{{ t('admin.thLastLogin') }}</th>
                  <th class="sj-center">{{ t('admin.thRole') }}</th>
                  <th>{{ t('admin.thChangeRole') }}</th>
                  <th>{{ t('admin.thEsm') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="u in filteredUsersList" :key="u.id">
                  <td>
                    <div class="user-row-cell">
                      <img v-if="u.picture" :src="u.picture" class="user-row-avatar" alt="Avatar" />
                      <span v-else class="user-row-fallback">👤</span>
                      <div class="umc-name-col">
                        <strong>{{ u.name }}</strong>
                        <code class="admin-email-code">{{ u.email }}</code>
                      </div>
                    </div>
                  </td>
                  <td class="sj-num">{{ u.created_at ? new Date(u.created_at).toLocaleDateString(bcp47Locale) : '-' }}</td>
                  <td class="sj-num">{{ u.last_login ? new Date(u.last_login).toLocaleString(bcp47Locale) : '-' }}</td>
                  <td class="sj-center">
                    <span
                      class="role-badge"
                      :class="{
                        'role-admin': u.role === 'ADMIN',
                        'role-pro': u.role === 'USER_PRO',
                        'role-user': u.role !== 'ADMIN' && u.role !== 'USER_PRO',
                      }"
                    >
                      {{ u.role === 'ADMIN' ? 'ADMIN' : (u.role === 'USER_PRO' ? t('auth.roleProFull') : t('auth.roleBasicFull')) }}
                    </span>
                  </td>
                  <td>
                    <AppSelect
                      class="role-select"
                      size="sm"
                      :model-value="u.role === 'USER_LITE' ? 'USER' : u.role"
                      :disabled="updatingUserId === u.id"
                      :title="t('admin.rolePermLabel')"
                      :options="roleSelectOptions"
                      @update:model-value="(val) => changeUserRole(u, String(val))"
                    />
                  </td>
                  <td>
                    <div class="admin-esm-cell">
                      <div v-if="u.esm_summary?.connected" class="admin-esm-status">
                        <span class="esm-linked-pill">✅ {{ u.esm_summary.team_name || t('admin.esmSynced') }}</span>
                      </div>
                      <div class="admin-esm-controls">
                        <input
                          v-model="esmTeamDrafts[u.id]"
                          type="text"
                          class="form-input esm-tid-input"
                          :placeholder="t('admin.esmTidPh')"
                          :disabled="savingEsmUserId === u.id"
                        />
                        <button
                          type="button"
                          class="btn-esm-save"
                          :disabled="savingEsmUserId === u.id || !(esmTeamDrafts[u.id] || '').trim()"
                          @click="assignUserEsmTeam(u)"
                          :title="t('admin.esmAssignTitle')"
                        >
                          {{ savingEsmUserId === u.id ? '⏳' : (u.esm_summary?.connected ? '🔄' : '🔗') }}
                        </button>
                        <button
                          v-if="u.esm_summary?.connected"
                          type="button"
                          class="btn-esm-unlink"
                          :disabled="savingEsmUserId === u.id"
                          @click="unlinkUserEsmTeam(u)"
                          :title="t('admin.esmUnlinkTitle')"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- KARTY MOBILNE UŻYTKOWNIKÓW (<= 768px) — płaska, lekka lista -->
          <div class="users-mobile-cards mobile-users-only">
            <div v-for="u in filteredUsersList" :key="'mu_' + u.id" class="user-m-card">
              <div class="umc-top">
                <div class="user-row-cell umc-ident">
                  <img v-if="u.picture" :src="u.picture" class="user-row-avatar" alt="Avatar" />
                  <span v-else class="user-row-fallback">👤</span>
                  <div class="umc-name-col">
                    <strong class="umc-name">{{ u.name }}</strong>
                    <code class="umc-email">{{ u.email }}</code>
                  </div>
                </div>
                <span
                  class="role-badge umc-role-badge"
                  :class="{
                    'role-admin': u.role === 'ADMIN',
                    'role-pro': u.role === 'USER_PRO',
                    'role-user': u.role !== 'ADMIN' && u.role !== 'USER_PRO',
                  }"
                >
                  {{ u.role === 'ADMIN' ? 'ADMIN' : (u.role === 'USER_PRO' ? t('auth.roleProFull') : t('auth.roleBasicFull')) }}
                </span>
              </div>

              <div class="umc-controls-row">
                <div class="umc-control umc-control-role">
                  <AppSelect
                    class="role-select role-select-mobile"
                    size="sm"
                    :model-value="u.role === 'USER_LITE' ? 'USER' : u.role"
                    :disabled="updatingUserId === u.id"
                    :title="t('admin.rolePermLabel')"
                    :options="roleSelectOptions"
                    @update:model-value="(val) => changeUserRole(u, String(val))"
                  />
                </div>
                <div class="umc-control umc-control-esm">
                  <input
                    v-model="esmTeamDrafts[u.id]"
                    type="text"
                    class="form-input esm-tid-input esm-tid-compact"
                    :placeholder="u.esm_summary?.connected ? (u.esm_summary.team_name || 'ESM ID') : t('admin.esmTidPh')"
                    :disabled="savingEsmUserId === u.id"
                  />
                  <button
                    type="button"
                    class="btn-esm-save"
                    :disabled="savingEsmUserId === u.id || !(esmTeamDrafts[u.id] || '').trim()"
                    @click="assignUserEsmTeam(u)"
                    :title="t('admin.esmAssignTitle')"
                  >
                    {{ savingEsmUserId === u.id ? '⏳' : (u.esm_summary?.connected ? '🔄' : '🔗') }}
                  </button>
                  <button
                    v-if="u.esm_summary?.connected"
                    type="button"
                    class="btn-esm-unlink"
                    :disabled="savingEsmUserId === u.id"
                    @click="unlinkUserEsmTeam(u)"
                    :title="t('admin.esmUnlinkTitle')"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div v-if="u.esm_summary?.connected" class="umc-esm-meta">
                <span class="esm-linked-pill">✅ {{ u.esm_summary.team_name || 'OK' }}</span>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="empty-filter-state">
          <p>{{ t('admin.emptyUsersFiltered') }}</p>
          <button type="button" class="btn-secondary" @click="clearUserFilters">
            {{ t('admin.resetFiltersBtn') }}
          </button>
        </div>
      </div>
      <p v-else class="empty-state">{{ t('admin.emptyUsersDb') }}</p>
    </div>
  </div>
</template>

<style scoped>
.user-row-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}
.user-row-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}
.user-row-fallback {
  font-size: 1.25rem;
}

.role-badge {
  font-size: 0.72rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 4px;
  letter-spacing: 0.04em;
  display: inline-block;
}
.role-admin {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}
.role-pro {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}
.role-user {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
}

.role-select {
  min-width: 170px;
  max-width: 220px;
}

.role-select-mobile {
  min-width: 0;
  max-width: 100%;
  width: 100%;
}

.alert-success-box {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  margin-bottom: 14px;
  font-size: 0.88rem;
}
.alert-error-box {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  margin-bottom: 14px;
  font-size: 0.88rem;
}

.users-toolbar {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 16px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 13px 15px;
}
.users-search-box {
  position: relative;
  width: 100%;
}
.search-icon {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 0.92rem;
  color: var(--color-text-muted);
  pointer-events: none;
}
.users-search-input {
  padding-left: 36px !important;
  padding-right: 36px !important;
}
.btn-clear-search {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  color: var(--color-text-muted);
  cursor: pointer;
  font-weight: 700;
  font-size: 0.85rem;
  padding: 4px;
}
.btn-clear-search:hover {
  color: var(--color-danger);
}
.users-filter-group {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.filter-role-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.role-filter-pill {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.14s ease;
}
.role-filter-pill:hover {
  border-color: var(--color-border-strong);
}
.role-filter-pill.active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
}
.role-filter-pill.pill-admin.active {
  background: var(--color-danger);
  border-color: var(--color-danger);
}
.role-filter-pill.pill-pro.active {
  background: var(--color-warning);
  border-color: var(--color-warning);
  color: #0f172a;
}
.role-filter-pill.pill-user.active {
  background: var(--table-head-bg);
  border-color: var(--table-head-bg);
  color: var(--table-head-text);
}
.btn-reset-filters {
  background: none;
  border: none;
  color: var(--color-primary);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  padding: 4px 8px;
}
.btn-reset-filters:hover {
  text-decoration: underline;
}

.esm-season-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  padding: 8px 12px;
  border-radius: var(--radius-sm);
}
.esm-season-label {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-info-text);
}
.esm-season-input {
  max-width: 260px;
  font-family: var(--font-mono);
  font-size: 0.8rem;
  padding: 5px 9px;
}

.table-summary-bar {
  font-size: 0.8rem;
  color: var(--color-text-muted);
  margin-bottom: 8px;
  padding: 0 2px;
}
.loading-state {
  text-align: center;
  padding: 30px;
  color: var(--color-text-muted);
  font-style: italic;
}
.empty-filter-state {
  text-align: center;
  padding: 30px;
  background: var(--color-surface-subtle);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  color: var(--color-text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.admin-email-code {
  display: inline-block;
  max-width: 210px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.admin-esm-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 210px;
}
.esm-linked-pill {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-success-text);
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  padding: 1px 7px;
  border-radius: 999px;
}
.admin-esm-controls {
  display: flex;
  align-items: center;
  gap: 4px;
}
.esm-tid-input {
  flex: 1;
  min-width: 96px;
  max-width: 165px;
  font-family: var(--font-mono);
  font-size: 0.76rem;
  padding: 5px 8px;
}
.esm-tid-compact {
  max-width: none;
  min-width: 0;
  padding: 5px 7px;
  font-size: 0.74rem;
}
.btn-esm-save,
.btn-esm-unlink {
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: 5px 8px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}
.btn-esm-save:hover:not(:disabled) {
  background: var(--color-info-soft);
  border-color: var(--color-info-border);
}
.btn-esm-unlink {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}
.btn-esm-save:disabled,
.btn-esm-unlink:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.users-mobile-cards.mobile-users-only {
  display: none;
}
.user-m-card {
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 0;
  padding: 10px 2px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.user-m-card:first-child {
  border-top: 1px solid var(--color-border);
}
.umc-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.umc-ident {
  min-width: 0;
  flex: 1;
  gap: 8px;
}
.umc-name-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.umc-name {
  font-size: 0.88rem;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.umc-email {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.umc-role-badge {
  flex-shrink: 0;
  font-size: 0.66rem;
  padding: 2px 6px;
}
.umc-controls-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.umc-control-role {
  flex: 1 1 155px;
  min-width: 150px;
}
.umc-control-esm {
  flex: 1 1 130px;
  min-width: 120px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.umc-esm-meta {
  display: flex;
  align-items: center;
}

@media (max-width: 768px) {
  .desktop-users-only {
    display: none !important;
  }
  .users-mobile-cards.mobile-users-only {
    display: flex;
    flex-direction: column;
    gap: 0;
    margin-top: 6px;
  }
}
</style>
