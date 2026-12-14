import {
  PCB_LAYER_EXTENSIONS,
  createFileViewerTranslator,
  type FileRenderContext,
  type FileViewerRenderedInstance,
  type FileViewerMessageKey
} from '@file-viewer/core'
import { check, type Bounds } from './geometry.js'
import { context2d, paintPath } from './paint.js'
import type { Side } from './board.js'

const styles = `
.fv-plot{display:flex;flex-direction:column;position:relative;height:100%;min-height:240px;width:100%;overflow:hidden;background:#0e1d26;color:#dfeaf2;color-scheme:dark;font:13px/1.4 system-ui,sans-serif}
.fv-plot header,.fv-plot footer,.fv-plot nav{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.fv-plot header,.fv-plot footer{justify-content:space-between;padding:10px 14px;z-index:1}
.fv-plot header{border-bottom:1px solid #2c404e}
.fv-plot footer{font-size:12px;color:#bbd1dd;font-variant-numeric:tabular-nums;border-top:1px solid #2c404e}
.fv-plot button{cursor:pointer;min-width:34px;min-height:34px;padding:5px 10px;border:1px solid #375061;border-radius:7px;background:#182b37;color:inherit;font:inherit}
.fv-plot button:hover{background:#294452}.fv-plot button[aria-pressed=true]{background:#9de7d7;color:#0e292b;border-color:#9de7d7}
.fv-plot button:focus-visible{outline:2px solid #78c9f7;outline-offset:1px}.fv-plot button:disabled{opacity:.55;cursor:wait}
.fv-plot figure{flex:1;margin:0;min-height:140px;position:relative;overflow:hidden;background:#0a1720}
.fv-plot canvas{display:block;width:100%;height:100%;position:absolute;inset:0;touch-action:pan-y}
.fv-plot figcaption{position:absolute;inset:0;display:grid;place-content:center;pointer-events:none}
.fv-plot [role=status]{color:#f5c67e}
`
type Scene = {
  box: Bounds
  empty: boolean
  mirror?: boolean
  paint: (ctx: CanvasRenderingContext2D, scale: number) => void
  info: () => string
}
type Button = (
  fn: () => void,
  key: FileViewerMessageKey,
  pressed?: boolean,
  label?: string
) => HTMLButtonElement
type Translator = ReturnType<typeof createFileViewerTranslator>

function viewport(canvas: HTMLCanvasElement, t: Translator, add: Button, failure: () => void) {
  const win = canvas.ownerDocument.defaultView!
  const ctx = context2d(canvas)
  let scene: Scene | undefined
  let zoom = 1,
    x = 0,
    y = 0,
    frame = 0
  let drag: { x: number; y: number; id: number } | undefined
  const draw = () => {
    frame = 0
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!width || !height || !scene) return
    const ratio = Math.min(
      win.devicePixelRatio || 1,
      2,
      Math.sqrt(4_000_000 / (width * height)),
      4096 / Math.max(width, height)
    )
    const w = Math.max(1, Math.round(width * ratio)),
      h = Math.max(1, Math.round(height * ratio))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (scene.empty) return
    const { left, right, top, bottom } = scene.box
    const scale =
      Math.min(w / Math.max(1e-6, right - left), h / Math.max(1e-6, top - bottom)) * 0.9 * zoom
    ctx.translate(w / 2 + x * ratio, h / 2 + y * ratio)
    ctx.scale(scene.mirror ? -scale : scale, -scale)
    ctx.translate(-(left + right) / 2, -(top + bottom) / 2)
    try {
      scene.paint(ctx, scale)
    } catch {
      failure()
    }
  }
  const request = () => {
    if (!frame) frame = win.requestAnimationFrame(draw)
  }
  function resize(value: number, px = 0, py = 0) {
    const next = Math.min(64, Math.max(1, value))
    x = next === 1 ? 0 : px + ((x - px) * next) / zoom
    y = next === 1 ? 0 : py + ((y - py) * next) / zoom
    zoom = next
    reset.textContent = t.formatNumber(zoom, { style: 'percent', maximumFractionDigits: 0 })
    canvas.style.touchAction = zoom > 1 ? 'none' : 'pan-y'
    canvas.style.cursor = zoom > 1 ? 'grab' : 'default'
    request()
  }
  add(() => resize(zoom / 1.4), 'toolbar.zoomOut', undefined, '−')
  const reset = add(() => resize(1), 'toolbar.zoomReset', undefined, '100%')
  add(() => resize(zoom * 1.4), 'toolbar.zoomIn', undefined, '+')
  canvas.onwheel = (event) => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    resize(
      zoom * Math.exp(-event.deltaY * 0.002),
      event.offsetX - canvas.clientWidth / 2,
      event.offsetY - canvas.clientHeight / 2
    )
  }
  canvas.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || zoom === 1) return
    drag = { x: event.clientX - x, y: event.clientY - y, id: event.pointerId }
    canvas.setPointerCapture(event.pointerId)
  }
  canvas.onpointermove = (event) => {
    if (drag?.id !== event.pointerId) return
    x = event.clientX - drag.x
    y = event.clientY - drag.y
    request()
  }
  canvas.onlostpointercapture = () => {
    drag = undefined
  }
  const watcher = new win.ResizeObserver(request)
  watcher.observe(canvas)
  return {
    show(next: Scene, fit: boolean) {
      scene = next
      if (fit) resize(1)
      if (frame) win.cancelAnimationFrame(frame)
      draw()
    },
    release() {
      watcher.disconnect()
      if (frame) win.cancelAnimationFrame(frame)
      canvas.width = canvas.height = 0
      scene = undefined
    }
  }
}

export async function renderFabrication(
  buffer: ArrayBuffer,
  target: HTMLDivElement,
  type: string,
  context?: FileRenderContext
): Promise<FileViewerRenderedInstance> {
  const doc = target.ownerDocument
  const t = createFileViewerTranslator(context?.i18n || context?.options)
  const name = context?.filename || 'preview.' + type
  const root = doc.createElement('section')
  root.className = 'fv-plot'
  const style = doc.createElement('style')
  style.textContent = styles
  const header = doc.createElement('header'),
    choices = doc.createElement('nav'),
    controls = doc.createElement('nav')
  const figure = doc.createElement('figure'),
    canvas = doc.createElement('canvas'),
    empty = doc.createElement('figcaption')
  canvas.setAttribute('aria-label', name)
  const footer = doc.createElement('footer'),
    info = doc.createElement('span'),
    message = doc.createElement('span')
  message.setAttribute('role', 'status')
  header.append(choices, controls)
  figure.append(canvas, empty)
  footer.append(info, message)
  root.append(style, header, figure, footer)
  function buttons(owner: HTMLElement): Button {
    return (fn, key, pressed, label) => {
      const node = doc.createElement('button')
      node.type = 'button'
      if (label) {
        node.textContent = label
        t.attr(node, 'aria-label', key)
      } else t.text(node, key)
      t.attr(node, 'title', key)
      if (pressed !== undefined) node.setAttribute('aria-pressed', String(pressed))
      node.onclick = fn
      owner.append(node)
      return node
    }
  }
  const add = buttons(choices)
  const controller = new AbortController()
  const stop = () => controller.abort()
  check(context?.signal)
  const signal = controller.signal
  let scene: Scene | undefined, notice: FileViewerMessageKey | undefined
  function describe() {
    empty.textContent = scene?.empty ? t('eda.ui.empty.noGeometry.title') : ''
    info.textContent = scene?.info() || ''
    message.textContent = notice ? t(notice, { type: type.toUpperCase() }) : ''
  }
  let view: ReturnType<typeof viewport> | undefined
  let off: (() => void) | undefined
  function release() {
    stop()
    context?.signal?.removeEventListener('abort', stop)
    off?.()
    view?.release()
    t.release(root)
    root.remove()
  }
  const pressed = (el: HTMLButtonElement, active: boolean) =>
    el.setAttribute('aria-pressed', String(active))
  function show(next: Scene, fit: boolean, warnings: boolean) {
    scene = next
    notice = warnings ? 'eda.ui.plot.partial' : undefined
    describe()
    view?.show(next, fit)
  }
  try {
    view = viewport(canvas, t, buttons(controls), () => {
      notice = 'eda.ui.plot.partial'
      describe()
    })
    off = context?.i18n?.subscribe(describe)
    context?.signal?.addEventListener('abort', stop, { once: true })
    target.append(root)
    if (PCB_LAYER_EXTENSIONS.includes(type)) {
      const { parseLayer, projectBoard, assemble, boardSiblings } = await import('./board.js')
      const first = await parseLayer(buffer, name, type, signal)
      check(signal)
      const related = boardSiblings(context?.relatedFiles, name)
      let layers = [first]
      const options = new Map<Side, HTMLButtonElement>()
      let request = 0
      let pending: Promise<typeof layers> | undefined
      const choose = async (side: Side) => {
        const id = ++request
        if (side !== 'single' && layers.length === 1) {
          notice = 'eda.ui.state.loading'
          describe()
          try {
            pending ??= assemble(first, buffer.byteLength, related, signal)
            const result = await pending
            if (id !== request || signal.aborted) return
            layers = result
          } catch {
            pending = undefined
            if (id === request && !signal.aborted) {
              notice = 'eda.ui.plot.boardFailed'
              describe()
            }
            return
          }
        }
        options.forEach((button, value) => pressed(button, value === side))
        const board = projectBoard(layers, side)
        const { left, right, bottom, top } = board.box
        const mm = (value: number) => t.formatNumber(value, { maximumFractionDigits: 3 })
        show(
          {
            box: board.box,
            empty: !board.count,
            mirror: side === 'bottom',
            paint: board.paint,
            info: () =>
              (side === 'single' ? type.toUpperCase() : t('eda.ui.plot.board')) +
              (board.count
                ? '  ·  ' +
                  mm(right - left) +
                  ' × ' +
                  mm(top - bottom) +
                  ' mm  ·  ' +
                  t('eda.ui.panel.itemCount', { count: board.count })
                : '')
          },
          true,
          board.warnings
        )
      }
      if (related.length) {
        for (const side of ['single', 'top', 'bottom'] as const) {
          options.set(
            side,
            add(
              () => {
                void choose(side)
              },
              `eda.ui.plot.${side}`,
              side === 'single'
            )
          )
        }
      } else choices.textContent = type.toUpperCase()
      await choose('single')
    } else {
      const { parseToolpath, projectToolpath } = await import('./toolpath.js')
      const program = await parseToolpath(buffer, signal)
      check(signal)
      let iso = false,
        rapid = true,
        path = projectToolpath(program, false)
      const redraw = (fit: boolean) =>
        show(
          {
            box: path.box,
            empty: false,
            info: () =>
              t('eda.ui.plot.toolpath') +
              '  ·  ' +
              t('eda.ui.panel.itemCount', { count: program.moves.length }) +
              '  ·  ' +
              program.tools
                .slice(0, 8)
                .map((id) => 'T' + id)
                .join(' '),
            paint: (ctx, scale) => paintPath(ctx, path, scale, rapid)
          },
          fit,
          !!program.warnings
        )
      const projection = add(
        () => {
          iso = !iso
          pressed(projection, iso)
          path = projectToolpath(program, iso)
          redraw(true)
        },
        'eda.ui.plot.toolpath',
        false,
        '3D'
      )
      const travel = add(
        () => {
          rapid = !rapid
          pressed(travel, rapid)
          redraw(false)
        },
        'eda.ui.plot.travel',
        true
      )
      redraw(true)
    }
    check(signal)
    return { $el: root, unmount: release }
  } catch (error) {
    release()
    throw error
  }
}
