import { computed, onMounted, onBeforeUnmount, ref } from 'vue'

type Theme = 'light' | 'dark'
const key = 'flyfish-site-theme-preference'
const valid = (value: string | null): value is Theme => value === 'light' || value === 'dark'

// First render must match the static HTML, even in dark mode or restricted storage.
export function useSubpageTheme(light: string, dark: string) {
  const theme = ref<Theme>('light')
  const explicit = ref(false)
  let preferred: Theme | undefined
  let media: MediaQueryList | undefined

  function apply(next: Theme) {
    theme.value = next
    document.documentElement.dataset.theme = next
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? dark : light)
  }

  function sync() {
    apply(preferred ?? (media?.matches ? 'dark' : 'light'))
  }

  onMounted(() => {
    const query = new URLSearchParams(location.search).get('theme')
    media = window.matchMedia('(prefers-color-scheme: dark)')
    if (valid(query)) {
      preferred = query
      explicit.value = true
    } else {
      try {
        const saved = localStorage.getItem(key)
        if (valid(saved)) preferred = saved
      } catch { /* Use the system setting. */ }
    }
    sync()
    media.addEventListener('change', sync)
  })
  onBeforeUnmount(() => media?.removeEventListener('change', sync))

  function toggleTheme() {
    preferred = theme.value === 'light' ? 'dark' : 'light'
    apply(preferred)
    try { localStorage.setItem(key, preferred) } catch { explicit.value = true }
    if (explicit.value) {
      const url = new URL(location.href)
      url.searchParams.set('theme', preferred)
      history.replaceState(history.state, '', url)
    }
  }
  const themeQuery = computed(() => explicit.value ? '?theme=' + theme.value : '')
  return { theme, toggleTheme, themeQuery }
}
