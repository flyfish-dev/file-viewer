import { ModelBackdrop } from './playback-model-backdrop'

// Dynamic imports belong to the page. Some bundlers insert preload helpers
// that read document and load the application entry, even inside a worker.
export const modelServices = {
  backdrop: () => new ModelBackdrop(),
  clip: () => import('./playback-model-clip')
}
export type ModelServices = typeof modelServices
