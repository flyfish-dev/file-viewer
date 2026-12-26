import { createApp, createSSRApp, type Component } from 'vue'

export type PageProps = { pathname: string }

export function pageLanguage(pathname: string) {
  return /^\/en(?:\/|$)/.test(pathname) ? 'en' : 'zh'
}

export function mountPage(page: Component) {
  const root = document.getElementById('app')!
  const init = root.hasChildNodes() ? createSSRApp : createApp
  init(page, { pathname: window.location.pathname }).mount(root)
}
