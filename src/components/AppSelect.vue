<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useI18n } from '../i18n'
import AppIcon from './AppIcon.vue'

export type AppSelectValue = string | number

export interface AppSelectOption {
  value: AppSelectValue
  label: string
  disabled?: boolean
  badge?: string
  group?: string
}

const props = withDefaults(
  defineProps<{
    modelValue: AppSelectValue | null | undefined
    options: AppSelectOption[]
    placeholder?: string
    disabled?: boolean
    size?: 'sm' | 'md'
    searchable?: boolean | 'auto'
    title?: string
    id?: string
    ariaLabel?: string
    searchPlaceholder?: string
    emptyText?: string
    active?: boolean
    variant?: 'default' | 'subtle'
    inline?: boolean
  }>(),
  {
    placeholder: '',
    disabled: false,
    size: 'md',
    searchable: 'auto',
    title: '',
    id: undefined,
    ariaLabel: undefined,
    searchPlaceholder: '',
    emptyText: '',
    active: false,
    variant: 'default',
    inline: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: AppSelectValue): void
  (e: 'change', value: AppSelectValue): void
}>()

const { t } = useI18n()

const uid = Math.random().toString(36).slice(2, 9)
const listboxId = `app-select-listbox-${uid}`

const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const popoverRef = ref<HTMLElement | null>(null)
const sheetRef = ref<HTMLElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const searchInputRef = ref<HTMLInputElement | null>(null)

const isOpen = ref(false)
const isMobile = ref(false)
const searchQuery = ref('')
const highlightedIdx = ref(-1)

const popoverStyle = ref<Record<string, string>>({
  top: '0px',
  left: '0px',
  minWidth: '180px',
  maxWidth: '420px',
})
const popoverListMaxHeight = ref(280)
const openDirection = ref<'down' | 'up'>('down')

let mediaQuery: MediaQueryList | null = null
let prevBodyOverflow: string | null = null

const syncIsMobile = () => {
  if (typeof window === 'undefined') return
  isMobile.value = window.matchMedia('(max-width: 768px)').matches
}

const isOptionSelected = (opt: AppSelectOption): boolean => {
  if (props.modelValue === null || props.modelValue === undefined) return false
  if (opt.value === props.modelValue) return true
  return String(opt.value) === String(props.modelValue)
}

const selectedOption = computed(() =>
  props.options.find((opt) => isOptionSelected(opt)),
)

const displayLabel = computed(() => {
  if (selectedOption.value) return selectedOption.value.label
  return props.placeholder || t('common.selectPlaceholder')
})

const isShowingPlaceholder = computed(() => !selectedOption.value)

const showSearch = computed(() => {
  if (props.searchable === true) return true
  if (props.searchable === false) return false
  return props.options.length > 10
})

const sheetHeading = computed(
  () =>
    props.title ||
    props.ariaLabel ||
    props.placeholder ||
    t('common.selectPlaceholder'),
)

const filteredOptions = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return props.options
  return props.options.filter((opt) => {
    if (opt.label.toLowerCase().includes(q)) return true
    if (opt.group && opt.group.toLowerCase().includes(q)) return true
    if (opt.badge && opt.badge.toLowerCase().includes(q)) return true
    return false
  })
})

type RenderItem =
  | { kind: 'group'; key: string; label: string }
  | { kind: 'option'; key: string; option: AppSelectOption; enabledIdx: number }

const enabledFilteredOptions = computed(() =>
  filteredOptions.value.filter((opt) => !opt.disabled),
)

const renderItems = computed<RenderItem[]>(() => {
  const items: RenderItem[] = []
  let lastGroup: string | undefined
  let enabledCounter = 0

  for (let i = 0; i < filteredOptions.value.length; i++) {
    const opt = filteredOptions.value[i]!
    if (opt.group && opt.group !== lastGroup) {
      items.push({
        kind: 'group',
        key: `grp-${i}-${opt.group}`,
        label: opt.group,
      })
      lastGroup = opt.group
    } else if (!opt.group) {
      lastGroup = undefined
    }

    const enabledIdx = opt.disabled ? -1 : enabledCounter++
    items.push({
      kind: 'option',
      key: `opt-${i}-${String(opt.value)}`,
      option: opt,
      enabledIdx,
    })
  }
  return items
})

const activeOptionId = computed(() => {
  if (!isOpen.value || highlightedIdx.value < 0) return undefined
  return `${listboxId}-opt-${highlightedIdx.value}`
})

const lockBodyScroll = () => {
  if (typeof document === 'undefined') return
  if (prevBodyOverflow === null) {
    prevBodyOverflow = document.body.style.overflow
  }
  document.body.style.overflow = 'hidden'
}

const unlockBodyScroll = () => {
  if (typeof document === 'undefined') return
  if (prevBodyOverflow !== null) {
    document.body.style.overflow = prevBodyOverflow
    prevBodyOverflow = null
  }
}

const updateDesktopPosition = async () => {
  if (!isOpen.value || isMobile.value || !triggerRef.value) return
  const rect = triggerRef.value.getBoundingClientRect()
  if (rect.bottom < 0 || rect.top > window.innerHeight) {
    closeDropdown(false)
    return
  }

  const vw = window.innerWidth
  const vh = window.innerHeight
  const margin = 12
  const spaceBelow = vh - rect.bottom - margin
  const spaceAbove = rect.top - margin

  const shouldOpenUp = spaceBelow < 220 && spaceAbove > spaceBelow
  openDirection.value = shouldOpenUp ? 'up' : 'down'

  const availHeight = Math.max(150, (shouldOpenUp ? spaceAbove : spaceBelow) - 6)
  const searchReserve = showSearch.value ? 50 : 0
  popoverListMaxHeight.value = Math.min(300, Math.max(120, availHeight - searchReserve))

  const minWidth = Math.max(rect.width, 168)
  const maxWidth = Math.min(440, vw - margin * 2)

  let left = rect.left
  if (left + minWidth > vw - margin) {
    left = Math.max(margin, vw - margin - minWidth)
  }

  popoverStyle.value = {
    top: shouldOpenUp ? 'auto' : `${Math.round(rect.bottom + 5)}px`,
    bottom: shouldOpenUp ? `${Math.round(vh - rect.top + 5)}px` : 'auto',
    left: `${Math.round(left)}px`,
    minWidth: `${Math.round(minWidth)}px`,
    maxWidth: `${Math.round(maxWidth)}px`,
  }

  await nextTick()
  if (!popoverRef.value || !isOpen.value) return
  const popRect = popoverRef.value.getBoundingClientRect()
  if (popRect.right > vw - margin) {
    const adjustedLeft = Math.max(margin, vw - margin - popRect.width)
    popoverStyle.value = {
      ...popoverStyle.value,
      left: `${Math.round(adjustedLeft)}px`,
    }
  }
}

const scrollHighlightedIntoView = () => {
  if (highlightedIdx.value < 0 || !listRef.value) return
  const el = listRef.value.querySelector(
    `[data-opt-idx="${highlightedIdx.value}"]`,
  ) as HTMLElement | null
  if (el) {
    el.scrollIntoView({ block: 'nearest' })
  }
}

const resetHighlightToSelected = () => {
  const list = enabledFilteredOptions.value
  if (list.length === 0) {
    highlightedIdx.value = -1
    return
  }
  const idx = list.findIndex((o) => isOptionSelected(o))
  highlightedIdx.value = idx >= 0 ? idx : 0
}

const openDropdown = async () => {
  if (props.disabled || isOpen.value) return
  syncIsMobile()
  searchQuery.value = ''
  isOpen.value = true
  resetHighlightToSelected()

  if (isMobile.value) {
    lockBodyScroll()
    await nextTick()
    sheetRef.value?.focus({ preventScroll: true })
    scrollHighlightedIntoView()
  } else {
    await updateDesktopPosition()
    await nextTick()
    if (showSearch.value) {
      searchInputRef.value?.focus({ preventScroll: true })
    }
    scrollHighlightedIntoView()
  }
}

const closeDropdown = (restoreFocus = false) => {
  if (!isOpen.value) return
  isOpen.value = false
  searchQuery.value = ''
  highlightedIdx.value = -1
  unlockBodyScroll()
  if (restoreFocus) {
    nextTick(() => {
      triggerRef.value?.focus({ preventScroll: true })
    })
  }
}

const toggleDropdown = () => {
  if (isOpen.value) {
    closeDropdown(true)
  } else {
    openDropdown()
  }
}

const selectOption = (opt: AppSelectOption) => {
  if (opt.disabled) return
  const changed = !isOptionSelected(opt)
  emit('update:modelValue', opt.value)
  if (changed) {
    emit('change', opt.value)
  }
  closeDropdown(true)
}

const moveHighlight = (delta: number) => {
  const len = enabledFilteredOptions.value.length
  if (len === 0) {
    highlightedIdx.value = -1
    return
  }
  if (highlightedIdx.value < 0) {
    highlightedIdx.value = delta > 0 ? 0 : len - 1
  } else {
    highlightedIdx.value = (highlightedIdx.value + delta + len) % len
  }
  nextTick(scrollHighlightedIntoView)
}

const onKeydown = (e: KeyboardEvent) => {
  if (props.disabled) return

  if (!isOpen.value) {
    if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Enter' ||
      e.key === ' '
    ) {
      e.preventDefault()
      openDropdown()
    }
    return
  }

  const isTypingInSearch = document.activeElement === searchInputRef.value

  switch (e.key) {
    case 'Escape':
      e.preventDefault()
      e.stopPropagation()
      closeDropdown(true)
      break
    case 'ArrowDown':
      e.preventDefault()
      moveHighlight(1)
      break
    case 'ArrowUp':
      e.preventDefault()
      moveHighlight(-1)
      break
    case 'Home':
      if (!isTypingInSearch && enabledFilteredOptions.value.length > 0) {
        e.preventDefault()
        highlightedIdx.value = 0
        nextTick(scrollHighlightedIntoView)
      }
      break
    case 'End':
      if (!isTypingInSearch && enabledFilteredOptions.value.length > 0) {
        e.preventDefault()
        highlightedIdx.value = enabledFilteredOptions.value.length - 1
        nextTick(scrollHighlightedIntoView)
      }
      break
    case 'Enter':
      if (highlightedIdx.value >= 0 && enabledFilteredOptions.value[highlightedIdx.value]) {
        e.preventDefault()
        selectOption(enabledFilteredOptions.value[highlightedIdx.value]!)
      }
      break
    case ' ':
      if (!isTypingInSearch) {
        e.preventDefault()
        if (highlightedIdx.value >= 0 && enabledFilteredOptions.value[highlightedIdx.value]) {
          selectOption(enabledFilteredOptions.value[highlightedIdx.value]!)
        }
      }
      break
    case 'Tab':
      closeDropdown(false)
      break
  }
}

const onDocumentPointerDown = (e: PointerEvent) => {
  if (!isOpen.value || isMobile.value) return
  const target = e.target as Node | null
  if (!target) return
  if (rootRef.value?.contains(target) || popoverRef.value?.contains(target)) {
    return
  }
  closeDropdown(false)
}

const onWindowScrollOrResize = () => {
  if (!isOpen.value) return
  syncIsMobile()
  if (isMobile.value) {
    lockBodyScroll()
  } else {
    unlockBodyScroll()
    updateDesktopPosition()
  }
}

watch(searchQuery, () => {
  if (!isOpen.value) return
  resetHighlightToSelected()
})

watch(
  () => props.disabled,
  (val) => {
    if (val && isOpen.value) closeDropdown(false)
  },
)

onMounted(() => {
  syncIsMobile()
  if (typeof window !== 'undefined') {
    mediaQuery = window.matchMedia('(max-width: 768px)')
    mediaQuery.addEventListener?.('change', syncIsMobile)
    window.addEventListener('resize', onWindowScrollOrResize, { passive: true })
    window.addEventListener('scroll', onWindowScrollOrResize, true)
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', onDocumentPointerDown, true)
  }
})

onBeforeUnmount(() => {
  unlockBodyScroll()
  if (typeof window !== 'undefined') {
    mediaQuery?.removeEventListener?.('change', syncIsMobile)
    window.removeEventListener('resize', onWindowScrollOrResize)
    window.removeEventListener('scroll', onWindowScrollOrResize, true)
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  }
})
</script>

<template>
  <div
    ref="rootRef"
    class="app-select"
    :class="[
      `app-select--${size}`,
      `app-select--${variant}`,
      {
        'is-open': isOpen,
        'is-disabled': disabled,
        'is-active': active,
        'is-inline': inline,
      },
    ]"
  >
    <button
      :id="id"
      ref="triggerRef"
      type="button"
      class="app-select-trigger"
      role="combobox"
      :aria-expanded="isOpen"
      :aria-controls="listboxId"
      :aria-activedescendant="activeOptionId"
      aria-haspopup="listbox"
      :aria-label="ariaLabel || title || undefined"
      :disabled="disabled"
      @click="toggleDropdown"
      @keydown="onKeydown"
    >
      <span
        class="app-select-value"
        :class="{ 'is-placeholder': isShowingPlaceholder }"
      >
        {{ displayLabel }}
      </span>
      <span
        v-if="selectedOption?.badge"
        class="app-select-trigger-badge"
      >
        {{ selectedOption.badge }}
      </span>
      <AppIcon
        name="chevron-down"
        :size="size === 'sm' ? 14 : 15"
        class="app-select-chevron"
      />
    </button>

    <Teleport to="body">
      <!-- DESKTOP DROPDOWN POPOVER (> 768px) -->
      <div
        v-if="isOpen && !isMobile"
        ref="popoverRef"
        class="app-select-popover"
        :class="`from-${openDirection}`"
        :style="popoverStyle"
        @keydown="onKeydown"
      >
        <div v-if="showSearch" class="app-select-search-wrap">
          <AppIcon name="search" :size="14" class="app-select-search-icon" />
          <input
            ref="searchInputRef"
            v-model="searchQuery"
            type="text"
            class="app-select-search-input"
            :placeholder="searchPlaceholder || t('common.selectSearchPh')"
            :aria-label="searchPlaceholder || t('common.selectSearchPh')"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="app-select-search-clear"
            :aria-label="t('common.clear')"
            @click="searchQuery = ''; searchInputRef?.focus()"
          >
            <AppIcon name="x" :size="13" />
          </button>
        </div>

        <div
          :id="listboxId"
          ref="listRef"
          class="app-select-list"
          role="listbox"
          :style="{ maxHeight: `${popoverListMaxHeight}px` }"
        >
          <div v-if="filteredOptions.length === 0" class="app-select-empty">
            {{ emptyText || t('common.selectEmpty') }}
          </div>

          <template v-for="item in renderItems" :key="item.key">
            <div
              v-if="item.kind === 'group'"
              class="app-select-group-label"
              role="presentation"
            >
              {{ item.label }}
            </div>
            <button
              v-else
              :id="item.enabledIdx >= 0 ? `${listboxId}-opt-${item.enabledIdx}` : undefined"
              :data-opt-idx="item.enabledIdx >= 0 ? item.enabledIdx : undefined"
              type="button"
              role="option"
              class="app-select-option"
              :class="{
                'is-selected': isOptionSelected(item.option),
                'is-highlighted': item.enabledIdx >= 0 && item.enabledIdx === highlightedIdx,
                'is-disabled': item.option.disabled,
              }"
              :aria-selected="isOptionSelected(item.option)"
              :disabled="item.option.disabled"
              @mouseenter="item.enabledIdx >= 0 && (highlightedIdx = item.enabledIdx)"
              @click="selectOption(item.option)"
            >
              <span class="app-select-option-label">{{ item.option.label }}</span>
              <span v-if="item.option.badge" class="app-select-option-badge">
                {{ item.option.badge }}
              </span>
              <AppIcon
                v-if="isOptionSelected(item.option)"
                name="check"
                :size="14"
                class="app-select-option-check"
              />
            </button>
          </template>
        </div>
      </div>

      <!-- MOBILE BOTTOM SHEET (<= 768px) -->
      <div
        v-if="isOpen && isMobile"
        class="app-select-sheet-backdrop"
        @click.self="closeDropdown(true)"
      >
        <div
          ref="sheetRef"
          class="app-select-sheet"
          role="dialog"
          aria-modal="true"
          :aria-label="sheetHeading"
          tabindex="-1"
          @keydown="onKeydown"
        >
          <div class="app-select-sheet-handle" aria-hidden="true"></div>

          <div class="app-select-sheet-header">
            <span class="app-select-sheet-title">{{ sheetHeading }}</span>
            <button
              type="button"
              class="app-select-sheet-close"
              :aria-label="t('common.close')"
              @click="closeDropdown(true)"
            >
              <AppIcon name="x" :size="18" />
            </button>
          </div>

          <div v-if="showSearch" class="app-select-search-wrap app-select-search-wrap--mobile">
            <AppIcon name="search" :size="16" class="app-select-search-icon" />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="text"
              class="app-select-search-input app-select-search-input--mobile"
              :placeholder="searchPlaceholder || t('common.selectSearchPh')"
              :aria-label="searchPlaceholder || t('common.selectSearchPh')"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="app-select-search-clear"
              :aria-label="t('common.clear')"
              @click="searchQuery = ''; searchInputRef?.focus()"
            >
              <AppIcon name="x" :size="15" />
            </button>
          </div>

          <div
            :id="listboxId"
            ref="listRef"
            class="app-select-list app-select-list--mobile"
            role="listbox"
          >
            <div v-if="filteredOptions.length === 0" class="app-select-empty">
              {{ emptyText || t('common.selectEmpty') }}
            </div>

            <template v-for="item in renderItems" :key="item.key">
              <div
                v-if="item.kind === 'group'"
                class="app-select-group-label app-select-group-label--mobile"
                role="presentation"
              >
                {{ item.label }}
              </div>
              <button
                v-else
                :id="item.enabledIdx >= 0 ? `${listboxId}-opt-${item.enabledIdx}` : undefined"
              :data-opt-idx="item.enabledIdx >= 0 ? item.enabledIdx : undefined"
                type="button"
                role="option"
                class="app-select-option app-select-option--mobile"
                :class="{
                  'is-selected': isOptionSelected(item.option),
                  'is-highlighted': item.enabledIdx >= 0 && item.enabledIdx === highlightedIdx,
                  'is-disabled': item.option.disabled,
                }"
                :aria-selected="isOptionSelected(item.option)"
                :disabled="item.option.disabled"
                @click="selectOption(item.option)"
              >
                <span class="app-select-option-label">{{ item.option.label }}</span>
                <span v-if="item.option.badge" class="app-select-option-badge">
                  {{ item.option.badge }}
                </span>
                <AppIcon
                  v-if="isOptionSelected(item.option)"
                  name="check"
                  :size="16"
                  class="app-select-option-check"
                />
              </button>
            </template>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.app-select {
  position: relative;
  display: inline-flex;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

.app-select.is-inline {
  width: auto;
}

.app-select-trigger {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 10px;
  min-height: 38px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-family: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  line-height: 1.25;
  text-align: left;
  white-space: normal;
  cursor: pointer;
  box-sizing: border-box;
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

.app-select--sm .app-select-trigger {
  padding: 5px 9px;
  min-height: 34px;
  font-size: 0.81rem;
  border-radius: var(--radius-sm);
}

.app-select--subtle .app-select-trigger {
  background: var(--color-surface-subtle);
  border-color: var(--color-border);
  font-weight: 700;
}

.app-select-trigger:hover:not(:disabled) {
  border-color: var(--color-primary);
}

.app-select.is-open .app-select-trigger {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-soft);
}

.app-select.is-active .app-select-trigger {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-weight: 700;
}

.app-select-trigger:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  background: var(--color-surface-subtle);
}

.app-select-value {
  flex: 1 1 auto;
  min-width: 0;
  white-space: normal;
  word-break: normal;
  overflow-wrap: break-word;
  text-align: left;
  line-height: 1.25;
}

.app-select-value.is-placeholder {
  color: var(--color-text-muted);
  font-weight: 500;
}

.app-select-trigger-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 700;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  white-space: nowrap;
}

.app-select-chevron {
  flex-shrink: 0;
  color: var(--color-text-muted);
  transition: transform 0.16s ease, color 0.16s ease;
}

.app-select.is-open .app-select-chevron {
  transform: rotate(180deg);
  color: var(--color-primary);
}

@media (max-width: 768px) {
  .app-select-trigger {
    padding: 6px 8px;
    min-height: 36px;
    font-size: 0.82rem;
    gap: 4px;
  }

  .app-select--sm .app-select-trigger {
    padding: 5px 8px;
    min-height: 34px;
    font-size: 0.79rem;
    gap: 4px;
  }
}
</style>

<style>
/* Style globalne dla Teleport (popover desktopowy i bottom-sheet mobilny) */
.app-select-popover {
  position: fixed;
  z-index: 12000;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-elevated);
  padding: 4px;
  box-sizing: border-box;
  overflow: hidden;
  animation: appSelectFadeIn 0.12s ease-out;
}

@keyframes appSelectFadeIn {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.app-select-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  margin-bottom: 4px;
  padding: 2px 4px 4px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.app-select-search-wrap--mobile {
  padding: 8px 14px;
  margin-bottom: 0;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}

.app-select-search-icon {
  position: absolute;
  left: 11px;
  color: var(--color-text-muted);
  pointer-events: none;
}

.app-select-search-wrap--mobile .app-select-search-icon {
  left: 24px;
}

.app-select-search-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 28px 6px 28px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-family: inherit;
  font-size: 0.82rem;
  line-height: 1.3;
}

.app-select-search-input:focus {
  outline: none;
  border-color: var(--color-primary);
  background: var(--color-surface);
}

.app-select-search-input--mobile {
  padding: 9px 34px 9px 34px;
  font-size: 16px !important;
  border-radius: var(--radius-md);
}

.app-select-search-clear {
  position: absolute;
  right: 9px;
  background: transparent;
  border: none;
  color: var(--color-text-muted);
  padding: 4px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
}

.app-select-search-wrap--mobile .app-select-search-clear {
  right: 20px;
}

.app-select-search-clear:hover {
  color: var(--color-text);
  background: var(--color-border-subtle);
}

.app-select-list {
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.app-select-list--mobile {
  flex: 1 1 auto;
  padding: 6px 10px max(14px, env(safe-area-inset-bottom));
  gap: 3px;
}

.app-select-empty {
  padding: 16px 12px;
  text-align: center;
  font-size: 0.84rem;
  color: var(--color-text-muted);
  font-style: italic;
}

.app-select-group-label {
  padding: 7px 9px 3px;
  font-size: 0.7rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
  border-top: 1px solid var(--color-border-subtle);
  margin-top: 4px;
  user-select: none;
}

.app-select-group-label:first-child {
  border-top: none;
  margin-top: 0;
}

.app-select-group-label--mobile {
  padding: 10px 10px 4px;
  font-size: 0.72rem;
}

.app-select-option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  padding: 7px 10px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text);
  font-family: inherit;
  font-size: 0.84rem;
  font-weight: 500;
  line-height: 1.35;
  text-align: left;
  white-space: normal;
  word-break: break-word;
  cursor: pointer;
  transition: background-color 0.1s ease, color 0.1s ease;
}

.app-select-option--mobile {
  min-height: 44px;
  padding: 10px 12px;
  font-size: 0.94rem;
  border-radius: var(--radius-md);
}

.app-select-option:hover:not(:disabled),
.app-select-option.is-highlighted:not(:disabled) {
  background: var(--color-surface-subtle);
  color: var(--color-text);
}

.app-select-option.is-selected {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-weight: 700;
}

.app-select-option.is-selected.is-highlighted {
  background: var(--color-primary-soft);
}

.app-select-option.is-disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.app-select-option-label {
  flex: 1 1 auto;
  min-width: 0;
  text-align: left;
  white-space: normal;
  word-break: break-word;
}

.app-select-option-badge {
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  white-space: nowrap;
}

.app-select-option-check {
  flex-shrink: 0;
  color: var(--color-primary);
}

/* Mobile bottom-sheet */
.app-select-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 12000;
  background: rgba(2, 6, 23, 0.58);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  animation: appSelectBackdropIn 0.16s ease-out;
}

@keyframes appSelectBackdropIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.app-select-sheet {
  width: 100%;
  max-width: 540px;
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  color: var(--color-text);
  border-top: 1px solid var(--color-border-strong);
  border-radius: 16px 16px 0 0;
  box-shadow: 0 -10px 32px rgba(2, 6, 23, 0.28);
  overflow: hidden;
  outline: none;
  animation: appSelectSheetUp 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes appSelectSheetUp {
  from {
    transform: translateY(24px);
    opacity: 0.85;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

.app-select-sheet-handle {
  width: 38px;
  height: 4px;
  border-radius: 999px;
  background: var(--color-border-strong);
  margin: 8px auto 2px;
  flex-shrink: 0;
}

.app-select-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px 10px;
  border-bottom: 1px solid var(--color-border-subtle);
  flex-shrink: 0;
}

.app-select-sheet-title {
  font-size: 0.96rem;
  font-weight: 800;
  color: var(--color-text);
  line-height: 1.3;
  white-space: normal;
  word-break: break-word;
}

.app-select-sheet-close {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}

.app-select-sheet-close:hover {
  color: var(--color-text);
  border-color: var(--color-border-strong);
}
</style>
