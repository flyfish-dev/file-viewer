// A real, relocatable input keeps the IIFE inventory replayable after cleanup.
import { PptxModelSession } from '@file-viewer/pptx/playback-model.js'
import { modelServices } from '@file-viewer/pptx/playback-model-services.js'

export const createSession = () => new PptxModelSession(modelServices)
