<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import TcsKoModal, { type TcsKoTarget } from '@/components/TcsKoModal.vue'
import { api } from '@/api/client'
import { useI18n } from '@/i18n'
import { buildFisSeasonOptions, getCurrentFisSeason, getFisSeasonRangeLabel } from '@/utils/season'

const { t, formatCategory, formatSessionsCount } = useI18n()

interface Country {
  code: string
  name: string
}

const countries = ref<Record<string, string>>({})
const calendarSeasonOptions = buildFisSeasonOptions(3)
const calendarSeason = ref(getCurrentFisSeason())
const calendarCategory = ref('WC')
const calendarEvents = ref<any[]>([])
const loadingCalendar = ref(true)
const calendarError = ref<string | null>(null)
const expandedCalendarKeys = ref<Record<string, boolean>>({})

const sessionTypeMap: Record<string, string> = {
  COMPETITION: 'Konkurs Główny',
  QUA: 'Kwalifikacje',
  QUALIFICATION: 'Kwalifikacje',
  TRAINING: 'Trening',
  TRIAL: 'Seria próbna',
}

const formatSessionType = (raw?: string | null) => {
  const code = String(raw || '').toUpperCase()
  const key = `session.${code}`
  const translated = t(key)
  if (translated !== key) return translated
  return sessionTypeMap[code] || raw || t('sessions.unknown')
}

const stripArrow = (label: string): string => label.replace(/\s*↗+$/g, '').trim()

const calendarSeasonSelectOptions = computed<AppSelectOption[]>(() => [
  ...calendarSeasonOptions.map((seasonOpt) => ({
    value: seasonOpt,
    label: t('sessions.seasonOpt', { range: getFisSeasonRangeLabel(seasonOpt), season: seasonOpt }),
  })),
  {
    value: '2025',
    label: t('sessions.seasonOpt', { range: '2024/2025', season: '2025' }),
  },
])

const calendarCategorySelectOptions = computed<AppSelectOption[]>(() => [
  { value: 'WC', label: `${formatCategory('WC')} (WC)` },
  { value: 'GP', label: `${formatCategory('GP')} (GP)` },
  { value: 'COC', label: `${formatCategory('COC')} (COC)` },
  { value: 'FC', label: `${formatCategory('FC')} (FC)` },
  { value: 'WSC', label: `${formatCategory('WSC')} (WSC)` },
  { value: 'OWG', label: `${formatCategory('OWG')} (OWG)` },
  { value: 'SFWC', label: `${formatCategory('SFWC')} (SFWC)` },
])

const getCalendarEventKey = (ev: any): string =>
  String(ev?.event_id || `${ev?.place || ''}_${ev?.date_label || ''}`)

const isCalendarEventExpanded = (ev: any): boolean =>
  Boolean(expandedCalendarKeys.value[getCalendarEventKey(ev)])

const toggleCalendarEvent = (ev: any) => {
  if (!ev?.sessions || ev.sessions.length === 0) return
  const key = getCalendarEventKey(ev)
  expandedCalendarKeys.value[key] = !expandedCalendarKeys.value[key]
}

const tournamentBadgeLabel = (tag?: string | null) => {
  if (tag === 'TCS') return t('sessions.tournamentTcs')
  if (tag === 'RAW_AIR') return t('sessions.tournamentRawAir')
  if (tag === 'PLANICA_7') return t('sessions.tournamentPlanica7')
  return ''
}

const fetchCountries = async () => {
  try {
    const data: Country[] = await api.get('/athletes/countries', { cacheTtlMs: 300000 })
    countries.value = data.reduce(
      (acc, curr) => {
        acc[curr.code] = curr.name
        return acc
      },
      {} as Record<string, string>,
    )
  } catch (e) {
    console.error('Błąd pobierania krajów:', e)
  }
}

const fetchCalendar = async () => {
  loadingCalendar.value = true
  calendarError.value = null
  expandedCalendarKeys.value = {}
  try {
    const data = await api.get<any>(
      `/stats/calendar?season=${encodeURIComponent(calendarSeason.value)}&category=${encodeURIComponent(calendarCategory.value)}`,
      { cacheTtlMs: 60000 },
    )
    calendarEvents.value = data.events || []
  } catch (e: any) {
    calendarError.value = e.message || t('sessions.errCalendar')
  } finally {
    loadingCalendar.value = false
  }
}

const koModalOpen = ref(false)
const koModalTarget = ref<TcsKoTarget | null>(null)

const openTcsKoModal = (ev: any) => {
  koModalTarget.value = {
    place: ev?.place,
    country: ev?.country,
    date: ev?.end_date,
    season: ev?.season,
    event_id: ev?.event_id,
  }
  koModalOpen.value = true
}

const closeTcsKoModal = () => {
  koModalOpen.value = false
}

onMounted(() => {
  fetchCountries()
  fetchCalendar()
})
</script>

<template>
  <div class="page">
    <div class="view-header">
      <div class="title-cluster">
        <h2>{{ t('nav.calendar') }}</h2>
        <span class="sub-counter" v-if="calendarEvents.length > 0">
          {{ t('sessions.calCount', { count: calendarEvents.length }) }}
        </span>
      </div>
      <RouterLink to="/sessions" class="header-subtle-link">
        <span>{{ t('sessions.tabSessions') }}</span>
        <span aria-hidden="true">→</span>
      </RouterLink>
    </div>

    <div class="filters-toolbar">
      <div class="filter-item">
        <label>{{ t('common.season') }}:</label>
        <AppSelect
          v-model="calendarSeason"
          size="sm"
          :title="t('common.season')"
          :options="calendarSeasonSelectOptions"
          @change="fetchCalendar"
        />
      </div>
      <div class="filter-item">
        <label>{{ t('sessions.cycleLabel') }}</label>
        <AppSelect
          v-model="calendarCategory"
          size="sm"
          :title="t('sessions.cycleLabel')"
          :options="calendarCategorySelectOptions"
          @change="fetchCalendar"
        />
      </div>
      <div class="filter-item filter-actions">
        <button
          type="button"
          class="btn-refresh-ghost"
          @click="fetchCalendar"
          :disabled="loadingCalendar"
          :title="t('sessions.refreshCalendar')"
        >
          <AppIcon name="refresh" :size="14" />
          <span>{{ t('common.refresh') }}</span>
        </button>
      </div>
    </div>

    <SkiLoader v-if="loadingCalendar">{{ t('sessions.loadingCalendar') }}</SkiLoader>
    <div v-else-if="calendarError" class="error-container">
      <p class="error-text">{{ calendarError }}</p>
      <button @click="fetchCalendar" class="btn-retry">{{ t('common.retry') }}</button>
    </div>

    <div v-else-if="calendarEvents.length > 0">
      <div class="table-responsive sj-table-wrap desktop-only">
        <table class="calendar-table sj-table sj-table--no-zebra">
          <thead>
            <tr>
              <th style="width: 170px">{{ t('sessions.calThDate') }}</th>
              <th>{{ t('sessions.calThPlace') }}</th>
              <th style="width: 155px">{{ t('sessions.calThStatus') }}</th>
              <th style="width: 240px; text-align: right">{{ t('sessions.calThActions') }}</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="ev in calendarEvents" :key="getCalendarEventKey(ev)">
              <tr
                :class="{
                  'cal-row-expandable': ev.sessions && ev.sessions.length > 0,
                  'cal-row-expanded': isCalendarEventExpanded(ev),
                }"
                @click="toggleCalendarEvent(ev)"
              >
                <td class="cal-date-cell">
                  <strong>{{ ev.date_label }}</strong>
                </td>
                <td>
                  <div class="location-row">
                    <CountryFlag
                      v-if="ev.country && ev.country !== 'FIS'"
                      :code="ev.country"
                      size="sm"
                      :title="countries[ev.country] || ev.country"
                    />
                    <span class="place-name">{{ ev.place }}</span>
                    <span v-if="ev.tournament_tag" class="cal-tourney-tag">
                      {{ tournamentBadgeLabel(ev.tournament_tag) }}
                    </span>
                  </div>
                </td>
                <td>
                  <span v-if="ev.status === 'COMPLETED'" class="cal-status-text done">
                    {{ t('sessions.calStatusDone', { count: ev.sessions_count }) }}
                  </span>
                  <span v-else-if="ev.status === 'IN_PROGRESS'" class="cal-status-text progress">
                    {{ t('sessions.calStatusProgress', { count: ev.sessions_count }) }}
                  </span>
                  <span v-else-if="ev.status === 'CANCELLED'" class="cal-status-text cancelled">
                    {{ t('sessions.calStatusCancelled') }}
                  </span>
                  <span v-else-if="ev.status === 'AWAITING_RESULTS' || ev.status === 'PAST'" class="cal-status-text awaiting">
                    {{ t('sessions.calStatusAwaiting') }}
                  </span>
                  <span v-else class="cal-status-text upcoming">
                    {{ t('sessions.calStatusUpcoming') }}
                  </span>
                </td>
                <td style="text-align: right">
                  <div class="cal-actions">
                    <button
                      v-if="ev.tournament_tag === 'TCS'"
                      type="button"
                      class="cal-action-subtle"
                      :title="t('sessions.koBtnTitle')"
                      @click.stop="openTcsKoModal(ev)"
                    >
                      <AppIcon name="swords" :size="13" />
                      <span>{{ t('sessions.koBtnLabel') }}</span>
                    </button>
                    <a
                      v-if="ev.url"
                      :href="ev.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="cal-fis-link"
                      @click.stop
                    >
                      FIS ↗
                    </a>
                    <button
                      v-if="ev.sessions && ev.sessions.length > 0"
                      type="button"
                      class="btn-cal-toggle-text"
                      :class="{ active: isCalendarEventExpanded(ev) }"
                      :aria-expanded="isCalendarEventExpanded(ev)"
                      :title="isCalendarEventExpanded(ev) ? t('sessions.collapseCalTitle') : t('sessions.expandCalTitle')"
                      @click.stop="toggleCalendarEvent(ev)"
                    >
                      <span>{{ t('sessions.calDrawerListBtn', { count: ev.sessions.length }) }}</span>
                      <span class="cal-arrow" aria-hidden="true">{{ isCalendarEventExpanded(ev) ? '▴' : '▾' }}</span>
                    </button>
                  </div>
                </td>
              </tr>

              <tr
                v-if="isCalendarEventExpanded(ev) && ev.sessions && ev.sessions.length > 0"
                class="cal-sessions-drawer-row"
              >
                <td colspan="4">
                  <div class="cal-sessions-panel">
                    <div class="cal-sessions-panel-head">
                      <span>{{ t('sessions.calSessionsHead') }} <strong>{{ ev.place }}</strong> ({{ ev.date_label }})</span>
                      <small>{{ formatSessionsCount(ev.sessions.length) }}</small>
                    </div>
                    <div class="cal-sessions-list">
                      <div
                        v-for="s in ev.sessions"
                        :key="s.id"
                        class="cal-session-item"
                      >
                        <div class="cal-session-main">
                          <span class="cal-session-date">
                            {{ s.date }}<template v-if="s.time"> · {{ s.time }}</template>
                          </span>
                          <span
                            class="cal-session-type-tag"
                            :class="(s.session_type || '').toLowerCase()"
                          >
                            {{ formatSessionType(s.session_type) }}
                          </span>
                          <span class="cal-session-title">
                            {{ s.title || ev.place }}
                          </span>
                          <span v-if="s.hillSize" class="cal-session-hill">
                            HS {{ s.hillSize }}
                          </span>
                          <span v-if="s.is_cancelled" class="cal-session-cancelled">
                            {{ t('sessions.cancelledSingle') }}
                          </span>
                        </div>
                        <RouterLink
                          :to="`/sessions/${s.id}`"
                          class="cal-row-link"
                        >
                          <span>{{ stripArrow(t('common.results')) }}</span>
                          <AppIcon name="chevron-right" :size="14" />
                        </RouterLink>
                      </div>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <!-- KARTY MOBILNE KALENDARZA -->
      <div class="mobile-cards-list mobile-only">
        <div
          v-for="ev in calendarEvents"
          :key="'m_' + getCalendarEventKey(ev)"
          class="calendar-m-card"
          :class="{ 'cal-card-expanded': isCalendarEventExpanded(ev) }"
          @click="toggleCalendarEvent(ev)"
        >
          <div class="cmc-top">
            <strong class="cmc-date">{{ ev.date_label }}</strong>
            <span v-if="ev.status === 'COMPLETED'" class="cal-status-text done">
              {{ t('sessions.calStatusDone', { count: ev.sessions_count }) }}
            </span>
            <span v-else-if="ev.status === 'IN_PROGRESS'" class="cal-status-text progress">
              {{ t('sessions.calStatusProgress', { count: ev.sessions_count }) }}
            </span>
            <span v-else-if="ev.status === 'CANCELLED'" class="cal-status-text cancelled">
              {{ t('sessions.calStatusCancelled') }}
            </span>
            <span v-else-if="ev.status === 'AWAITING_RESULTS' || ev.status === 'PAST'" class="cal-status-text awaiting">
              {{ t('sessions.calStatusAwaiting') }}
            </span>
            <span v-else class="cal-status-text upcoming">
              {{ t('sessions.calStatusUpcoming') }}
            </span>
          </div>

          <div class="cmc-location">
            <CountryFlag
              v-if="ev.country && ev.country !== 'FIS'"
              :code="ev.country"
              size="sm"
              :title="countries[ev.country] || ev.country"
            />
            <span class="place-name">{{ ev.place }}</span>
            <span v-if="ev.tournament_tag" class="cal-tourney-tag">
              {{ tournamentBadgeLabel(ev.tournament_tag) }}
            </span>
          </div>

          <div class="cmc-actions">
            <button
              v-if="ev.sessions && ev.sessions.length > 0"
              type="button"
              class="btn-cal-toggle-text cmc-toggle-btn"
              :class="{ active: isCalendarEventExpanded(ev) }"
              :aria-expanded="isCalendarEventExpanded(ev)"
              @click.stop="toggleCalendarEvent(ev)"
            >
              <span>{{ t('sessions.calSessionsLabel', { count: ev.sessions.length }) }}</span>
              <span class="cal-arrow" aria-hidden="true">{{ isCalendarEventExpanded(ev) ? '▴' : '▾' }}</span>
            </button>
            <button
              v-if="ev.tournament_tag === 'TCS'"
              type="button"
              class="cal-action-subtle cmc-secondary-btn"
              :title="t('sessions.koBtnTitle')"
              @click.stop="openTcsKoModal(ev)"
            >
              <AppIcon name="swords" :size="13" />
              <span>{{ t('sessions.koBtnLabel') }}</span>
            </button>
            <a
              v-if="ev.url"
              :href="ev.url"
              target="_blank"
              rel="noopener noreferrer"
              class="cal-fis-link cmc-fis-btn"
              @click.stop
            >
              FIS ↗
            </a>
          </div>

          <div
            v-if="isCalendarEventExpanded(ev) && ev.sessions && ev.sessions.length > 0"
            class="cal-sessions-panel cmc-sessions-panel"
            @click.stop
          >
            <div class="cal-sessions-list">
              <div
                v-for="s in ev.sessions"
                :key="'ms_' + s.id"
                class="cal-session-item cmc-session-item"
              >
                <div class="cal-session-main">
                  <span class="cal-session-date">
                    {{ s.date }}<template v-if="s.time"> · {{ s.time }}</template>
                  </span>
                  <span
                    class="cal-session-type-tag"
                    :class="(s.session_type || '').toLowerCase()"
                  >
                    {{ formatSessionType(s.session_type) }}
                  </span>
                  <span class="cal-session-title">{{ s.title || ev.place }}</span>
                  <span v-if="s.hillSize" class="cal-session-hill">HS {{ s.hillSize }}</span>
                  <span v-if="s.is_cancelled" class="cal-session-cancelled">{{ t('sessions.cancelledSingle') }}</span>
                </div>
                <RouterLink :to="`/sessions/${s.id}`" class="cal-row-link cmc-session-link">
                  <span>{{ stripArrow(t('common.results')) }}</span>
                  <AppIcon name="chevron-right" :size="14" />
                </RouterLink>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="no-results">
      {{ t('sessions.calEmpty') }}
    </div>

    <!-- Modal: Pary systemu KO (Turniej Czterech Skoczni) -->
    <TcsKoModal
      :open="koModalOpen"
      :target="koModalTarget"
      :countries="countries"
      @close="closeTcsKoModal"
    />
  </div>
</template>

<style scoped>
.page {
  background: var(--color-surface);
  padding: 20px 24px;
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  border: none;
}

.view-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.title-cluster {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.title-cluster h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.45em;
  font-weight: 800;
}

.sub-counter {
  color: var(--color-text-muted);
  font-size: 0.8em;
  font-weight: 600;
}

.header-subtle-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--color-text-secondary);
  text-decoration: none;
  font-size: 0.84em;
  font-weight: 600;
  padding: 4px 6px;
  border-radius: var(--radius-sm);
  transition: color 0.15s, background-color 0.15s;
}

.header-subtle-link:hover {
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

/* Filtry */
.filters-toolbar {
  display: flex;
  gap: 10px;
  background: var(--color-surface-subtle);
  padding: 12px 14px;
  border-radius: var(--radius-md);
  margin-bottom: 16px;
  flex-wrap: wrap;
  align-items: flex-end;
}

.filter-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 180px;
  min-width: 140px;
}

.filter-item label {
  font-size: 0.72em;
  color: var(--color-text-muted);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  height: 16px;
  line-height: 16px;
}

.filter-input-sm {
  padding: 6px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  font-size: 0.85em;
  color: var(--color-text);
  width: 100%;
  min-height: 36px;
  box-sizing: border-box;
}

select.filter-input-sm {
  padding-right: 26px;
  text-overflow: ellipsis;
}

.filter-input-sm:focus {
  outline: none;
  border-color: var(--color-primary);
}

.filter-actions {
  flex: 0 0 auto;
  min-width: auto;
  justify-content: flex-end;
  flex-direction: row;
  align-items: center;
}

.btn-refresh-ghost {
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 0.82em;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  height: 36px;
  transition: border-color 0.15s, color 0.15s, background-color 0.15s;
}

.btn-refresh-ghost:hover:not(:disabled) {
  border-color: var(--color-border-strong);
  color: var(--color-text);
  background: var(--color-surface);
}

.btn-refresh-ghost:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Tabela kalendarza */
.calendar-table {
  table-layout: auto;
}

.cal-date-cell strong {
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}

.location-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.place-name {
  color: var(--color-text);
  font-size: 0.95em;
  font-weight: 600;
}

.cal-tourney-tag {
  display: inline-block;
  font-size: 0.72em;
  font-weight: 700;
  color: var(--color-warning-text);
  background: var(--color-warning-soft);
  padding: 1px 6px;
  border-radius: 4px;
}

.cal-status-text {
  display: inline-flex;
  align-items: center;
  font-size: 0.78em;
  font-weight: 600;
  white-space: nowrap;
}

.cal-status-text::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-right: 6px;
  background: currentColor;
  opacity: 0.8;
}

.cal-status-text.done {
  color: var(--color-success-text);
}

.cal-status-text.progress {
  color: var(--color-warning-text);
}

.cal-status-text.upcoming {
  color: var(--color-info-text);
}

.cal-status-text.awaiting {
  color: var(--color-text-muted);
}

.cal-status-text.cancelled {
  color: var(--color-danger-text);
}

.cal-row-expandable {
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.cal-row-expandable:hover {
  background: var(--color-surface-subtle);
}

.cal-row-expanded {
  background: var(--color-primary-soft);
}

.cal-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

.btn-cal-toggle-text {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--color-primary);
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  font-size: 0.8em;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  min-height: 28px;
  transition: background-color 0.15s, color 0.15s;
}

.btn-cal-toggle-text:hover {
  background: var(--color-primary-soft);
}

.btn-cal-toggle-text.active {
  background: var(--color-primary-soft);
  color: var(--color-primary-hover);
}

.cal-arrow {
  font-size: 0.85em;
  line-height: 1;
}

.cal-action-subtle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--color-warning-text);
  font-size: 0.78em;
  font-weight: 700;
  padding: 4px 6px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s;
}

.cal-action-subtle:hover {
  background: var(--color-warning-soft);
}

.cal-fis-link {
  color: var(--color-text-muted);
  text-decoration: none;
  padding: 4px 5px;
  font-size: 0.78em;
  font-weight: 600;
  white-space: nowrap;
  transition: color 0.15s;
}

.cal-fis-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

/* Rozwinięty panel sesji weekendu */
.cal-sessions-drawer-row > td {
  background: var(--color-surface-subtle);
  padding: 8px 12px 12px;
  border-bottom: 1px solid var(--color-border);
}

.cal-sessions-panel {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.cal-sessions-panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px 12px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 0.8em;
  color: var(--color-text-secondary);
}

.cal-sessions-list {
  display: flex;
  flex-direction: column;
}

.cal-session-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.cal-session-item:last-child {
  border-bottom: none;
}

.cal-session-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.cal-session-date {
  font-size: 0.8em;
  font-weight: 700;
  color: var(--color-text-secondary);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.cal-session-type-tag {
  font-size: 0.72em;
  font-weight: 700;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.cal-session-type-tag.competition {
  color: var(--color-success-text);
}

.cal-session-type-tag.qualification {
  color: var(--color-info-text);
}

.cal-session-type-tag.trial {
  color: var(--color-warning-text);
}

.cal-session-title {
  font-size: 0.85em;
  color: var(--color-text);
  font-weight: 600;
}

.cal-session-hill {
  font-size: 0.75em;
  color: var(--color-text-muted);
  font-weight: 600;
}

.cal-session-cancelled {
  font-size: 0.72em;
  font-weight: 700;
  color: var(--color-danger-text);
}

.cal-row-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--color-primary);
  text-decoration: none;
  font-size: 0.82em;
  font-weight: 700;
  white-space: nowrap;
  padding: 3px 6px;
  border-radius: var(--radius-sm);
  transition: background-color 0.15s;
}

.cal-row-link:hover {
  background: var(--color-primary-soft);
}

.error-container {
  padding: 20px;
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  text-align: center;
  margin: 15px 0;
}

.error-text {
  color: var(--color-danger-text);
  font-weight: 700;
  font-size: 0.95em;
  margin-bottom: 10px;
}

.btn-retry {
  background: var(--color-danger);
  color: #ffffff;
  border: none;
  padding: 6px 14px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-weight: 600;
  font-size: 0.85em;
}

.no-results {
  text-align: center;
  color: var(--color-text-muted);
  padding: 30px;
  font-style: italic;
  font-size: 0.9em;
  background: var(--color-surface-subtle);
  border-radius: var(--radius-md);
}

.mobile-only {
  display: none;
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .desktop-only {
    display: none !important;
  }
  .mobile-only {
    display: flex;
  }
  .page {
    padding: 12px;
  }
  .filters-toolbar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    padding: 10px;
    align-items: end;
  }
  .filter-item {
    flex: none;
    min-width: 0;
    width: 100%;
  }
  .filter-actions {
    grid-column: 1 / -1;
    width: 100%;
    justify-content: flex-end;
  }
  .btn-refresh-ghost {
    width: 100%;
    justify-content: center;
  }
  .mobile-cards-list {
    flex-direction: column;
    gap: 0;
  }
  .calendar-m-card {
    background: transparent;
    border: none;
    border-bottom: 1px solid var(--color-border-subtle);
    padding: 12px 4px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .calendar-m-card:last-child {
    border-bottom: none;
  }
  .calendar-m-card.cal-card-expanded {
    background: var(--color-surface-subtle);
    border-radius: var(--radius-md);
    padding: 12px;
    margin: 4px 0;
  }
  .cmc-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .cmc-date {
    font-size: 0.82rem;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
  .cmc-location {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    font-size: 0.88rem;
  }
  .cmc-actions {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    margin-top: 2px;
  }
  .cmc-toggle-btn {
    padding: 5px 8px;
    min-height: 32px;
    margin-left: -8px;
  }
  .cmc-secondary-btn,
  .cmc-fis-btn {
    min-height: 32px;
    padding: 5px 8px;
    display: inline-flex;
    align-items: center;
  }
  .cmc-sessions-panel {
    margin-top: 4px;
  }
  .cmc-session-item {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .cmc-session-link {
    align-self: flex-end;
  }
}
</style>
