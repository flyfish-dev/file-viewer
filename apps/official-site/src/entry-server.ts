import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

import App from './App.vue'

/** Render the home page app to an HTML string for build-time prerendering. */
export async function render(pathname: string): Promise<string> {
  ;(globalThis as { __FV_SSR_PATH__?: string }).__FV_SSR_PATH__ = pathname
  return renderToString(createSSRApp(App))
}
