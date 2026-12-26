// Static articles work without JavaScript. Only the theme button needs a listener.
;(() => {
  const key = 'flyfish-site-theme-preference'
  const root = document.documentElement
  const system = matchMedia('(prefers-color-scheme: dark)')
  let preference
  try { preference = localStorage.getItem(key) } catch { /* System theme. */ }
  function apply() {
    root.dataset.theme = preference === 'light' || preference === 'dark'
      ? preference : system.matches ? 'dark' : 'light'
  }
  apply()
  system.addEventListener('change', apply)
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('[data-theme-switch]')
    button.hidden = false
    button.addEventListener('click', () => {
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark'
      apply()
      try { localStorage.setItem(key, preference) } catch { /* This page only. */ }
    })
  })
})()
