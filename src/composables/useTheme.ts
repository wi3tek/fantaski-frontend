import { computed, ref } from 'vue'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'fantaski_theme'

const getStoredPreference = (): ThemePreference => {
  if (typeof window === 'undefined') return 'light'
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  } catch {
    // ignore storage errors
  }
  return 'light'
}

const getSystemTheme = (): ResolvedTheme => {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

const theme = ref<ThemePreference>(getStoredPreference())
const systemTheme = ref<ResolvedTheme>(getSystemTheme())

const resolvedTheme = computed<ResolvedTheme>(() =>
  theme.value === 'system' ? systemTheme.value : theme.value
)

const applyThemeToDom = (resolved: ResolvedTheme) => {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute('data-theme', resolved)
  const metaTheme = document.querySelector('meta[name="theme-color"]')
  if (metaTheme) {
    metaTheme.setAttribute('content', resolved === 'dark' ? '#0b1220' : '#0284c7')
  }
}

let initialized = false

const ensureInitialized = () => {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  systemTheme.value = getSystemTheme()
  applyThemeToDom(resolvedTheme.value)

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent) => {
      systemTheme.value = e.matches ? 'dark' : 'light'
      if (theme.value === 'system') {
        applyThemeToDom(systemTheme.value)
      }
    }
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange)
    } else if (typeof (mq as any).addListener === 'function') {
      (mq as any).addListener(onChange)
    }
  }
}

export function useTheme() {
  ensureInitialized()

  const setTheme = (next: ThemePreference) => {
    theme.value = next
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next)
      } catch {
        // ignore storage errors
      }
    }
    applyThemeToDom(resolvedTheme.value)
  }

  const toggleTheme = () => {
    setTheme(resolvedTheme.value === 'dark' ? 'light' : 'dark')
  }

  const isDark = computed(() => resolvedTheme.value === 'dark')

  return {
    theme,
    resolvedTheme,
    isDark,
    setTheme,
    toggleTheme,
  }
}
