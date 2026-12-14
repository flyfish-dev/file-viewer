import {
  modelProgress,
  modelSize,
  modelCanvas,
  type Pose,
  type ModelProjection
} from './playback-model-view'
import type { ModelPair } from './playback-types'
import type { ModelBackdrop } from './playback-model-backdrop'

// Reuse the isolated model entry, including all its existing license inputs.
// Never execute a host application, a remote script or a generic shared chunk.
export function modelWorkerEntry(url: string | undefined, origin: string) {
  if (!url) return
  let entry
  try {
    entry = new URL(url)
  } catch {
    return
  }
  if (
    !/^https?:$/.test(entry.protocol) ||
    entry.origin !== origin ||
    entry.username ||
    entry.password
  )
    return
  if (/\/playback-model(?:-(?!services\b)[\w-]{8})?\.js$/.test(entry.pathname))
    return { url, type: 'module' as const }
  if (entry.pathname.endsWith('/pptx-model.js')) return { url, type: 'classic' as const }
}

const protocol = 'file-viewer:pptx-model:1'
type Setup = { type: 'open'; canvas: OffscreenCanvas; data: ArrayBuffer; initial?: Pose }
type ModelFrame = {
  type: 'frame'
  turn: number
  progress: number
  projection?: ModelProjection
  size?: { width: number; height: number }
}
type Reply = typeof protocol | 'loaded' | 'failed' | { turn: number }
type Renderer = (request: ModelFrame) => void

export type OpenModelRenderer = (setup: Setup, fail: () => void) => Promise<Renderer>

export function registerModelWorker(open: OpenModelRenderer) {
  if (
    typeof self === 'undefined' ||
    !('DedicatedWorkerGlobalScope' in self) ||
    self.name !== protocol
  )
    return
  let render: Renderer | undefined
  const send = (message: Reply) => self.postMessage(message)
  const fail = () => send('failed')
  self.onmessage = async ({ data }: MessageEvent<Setup | ModelFrame>) => {
    try {
      if (data.type === 'open') {
        render = await open(data, fail)
        send('loaded')
      } else if (render) {
        render(data)
        send({ turn: data.turn })
      }
    } catch {
      fail()
    }
  }
  send(protocol)
}

interface Turn {
  id: number
  pair: ModelPair
  projection: ModelProjection
  clock: Animation
  duration: number
  active: () => boolean
  finish: (stop?: () => void) => void
  progress?: number
  painted?: boolean
}

/** One transferable surface for one mobile Morph. A session retains at most
 * one model here. Other slide actors use the existing ordered compositor. */
export class ModelThread {
  private readonly view: Window
  private readonly canvas: HTMLCanvasElement
  private timer = 0
  private raf = 0
  private sequence = 0
  private turn?: Turn
  private loaded = false
  private closed = false
  private busy = false

  static open(
    moduleUrl: string,
    data: ArrayBuffer,
    stage: HTMLElement,
    backdrop: ModelBackdrop,
    initial: Pose | undefined,
    release: (failed: boolean) => void
  ) {
    const view = stage.ownerDocument.defaultView
    if (
      !view?.Worker ||
      !view.OffscreenCanvas ||
      !view.createImageBitmap ||
      !view.HTMLCanvasElement.prototype.transferControlToOffscreen
    )
      return
    const entry = modelWorkerEntry(moduleUrl, view.location.origin)
    if (!entry) return
    const canvas = modelCanvas(stage)
    const worker = new view.Worker(entry.url, { type: entry.type, name: protocol })
    return new ModelThread(worker, data, stage, canvas, backdrop, initial, release)
  }

  private constructor(
    private readonly worker: Worker,
    readonly data: ArrayBuffer,
    readonly stage: HTMLElement,
    canvas: HTMLCanvasElement,
    private readonly backdrop: ModelBackdrop,
    private readonly initial: Pose | undefined,
    private readonly release: (failed: boolean) => void
  ) {
    this.view = stage.ownerDocument.defaultView!
    this.canvas = canvas
    // The placeholder can be mounted before its first painted scene.
    // Exports in this interval should retain just the authored poster.
    canvas.dataset.pptxStaticHidden = ''
    worker.onerror = (event) => {
      // Loading the ordinary player is the recovery path for a blocked
      // worker script. Keep this failure local to the slideshow.
      event.preventDefault()
      this.fail()
    }
    worker.onmessageerror = this.fail
    worker.onmessage = this.receive
    this.timer = this.view.setTimeout(this.fail, 1000)
  }

  get playing() {
    return !!this.turn
  }

  play(
    pair: ModelPair,
    projection: ModelProjection,
    clock: Animation,
    duration: number,
    active: () => boolean
  ) {
    this.stop()
    this.view.clearTimeout(this.timer)
    this.timer = this.view.setTimeout(this.fail, Math.min(1200, duration))
    return new Promise<(() => void) | undefined>((finish) => {
      this.turn = { id: ++this.sequence, pair, projection, clock, duration, active, finish }
      this.update()
    })
  }

  private readonly receive = ({ data }: MessageEvent<Reply>) => {
    if (this.closed) return
    try {
      if (data === protocol) {
        // Do not detach the source GLB: a seek or fallback can still need it.
        const canvas = this.canvas.transferControlToOffscreen()
        this.worker.postMessage(
          {
            type: 'open',
            canvas,
            data: this.data,
            initial: this.turn ? undefined : this.initial
          } satisfies Setup,
          [canvas]
        )
      } else if (data === 'failed') this.fail()
      else if (data === 'loaded') {
        this.loaded = true
        if (!this.turn) this.idle()
        else this.update()
      } else {
        this.busy = false
        const turn = this.turn
        if (!turn || turn.id !== data.turn || turn.painted) return
        if (!turn.active() || turn.clock.playState === 'idle') return this.stop()
        this.view.clearTimeout(this.timer)
        const { source, target } = turn.pair
        void this.backdrop.paint(source, target).catch(() => {
          if (this.turn === turn) this.backdrop.restore()
        })
        turn.painted = true
        this.canvas.dataset.pptxModelScene = ''
        this.canvas.style.removeProperty('opacity')
        source.setAttribute('data-pptx-model-playing', '')
        target.setAttribute('data-pptx-model-playing', '')
        turn.finish(() => {
          if (this.turn === turn) this.stop()
        })
      }
    } catch {
      this.fail()
    }
  }

  private readonly update = () => {
    const turn = this.turn
    if (!turn || !this.loaded || this.closed) return
    if (!turn.active() || turn.clock.playState === 'idle') return this.stop()
    try {
      const progress = modelProgress(turn.clock, turn.duration)
      // Keep at most one frame in flight. Skip intermediate samples if a
      // texture upload takes longer than a frame, including during a seek.
      if (!this.busy && progress !== turn.progress) {
        const request: ModelFrame = { type: 'frame', turn: turn.id, progress }
        if (turn.progress === undefined) {
          // On WebKit a draw made before the layer is mounted may never
          // reach the display. Keep the posters until this turn paints.
          delete this.canvas.dataset.pptxModelScene
          this.canvas.style.opacity = '0'
          this.stage.append(this.canvas)
          request.projection = turn.projection
          request.size = modelSize(this.stage)
        }
        this.worker.postMessage(request)
        turn.progress = progress
        this.busy = true
      }
      this.raf = this.view.requestAnimationFrame(this.update)
    } catch {
      this.fail()
    }
  }

  private idle() {
    this.view.clearTimeout(this.timer)
    this.timer = this.view.setTimeout(() => this.dispose(), 5000)
  }

  private stop() {
    const turn = this.turn
    if (!turn) return
    this.turn = undefined
    this.view.cancelAnimationFrame(this.raf)
    this.canvas.remove()
    this.backdrop.restore()
    turn.pair.source.removeAttribute('data-pptx-model-playing')
    turn.pair.target.removeAttribute('data-pptx-model-playing')
    turn.finish()
    if (!this.closed) this.idle()
  }

  private readonly fail = () => this.dispose(true)

  dispose(failed = false) {
    if (this.closed) return
    this.closed = true
    this.stop()
    this.view.clearTimeout(this.timer)
    this.worker.terminate()
    this.release(failed)
  }
}
