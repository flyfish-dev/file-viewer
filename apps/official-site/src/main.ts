import { createApp, createSSRApp } from 'vue'

import App from './App.vue'
import './styles.css'
import './precision.css'
import './experience.css'
import './a-sections.css'
import './a-format-grid.css'
import './site-theme.css'
import './a-home.css'

// Production builds ship prerendered HTML (see scripts/prerender.mjs), so hydrate it. The dev
// server and any page without prerendered markup fall back to a normal client render.
const root = document.getElementById('app')!
const app = root.hasChildNodes() ? createSSRApp(App) : createApp(App)
app.mount(root)
