import { load } from './renderer-imports.mjs'

export const loadSlideShow = () => load('pptx-show.js')
export const loadModelPlayer = () => load('pptx-model.js').then(module => module.createSession())
