import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

import App from './App.vue'
import CliApp from './CliApp.vue'
import CommercialApp from './CommercialApp.vue'

export async function render(pathname: string): Promise<string> {
  const page = pathname.endsWith('/cli/') ? CliApp
    : pathname.endsWith('/commercial/') ? CommercialApp : App
  return renderToString(createSSRApp(page, { pathname }))
}

export { readingRoutes, renderReading } from './reading/render'
