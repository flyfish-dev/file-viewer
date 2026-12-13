import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { browserCorePlugin } from '../packages/build-support/browser-runtime-options.mjs'
import { launchBrowserForTest } from '../packages/build-support/browser-test-launch.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: {
    resolveDir: root,
    contents: `
    import image from './packages/renderers/image/src/image.ts'
    import fallback from './packages/core/src/renderers/image.ts'
    import { findFileViewerZoomProvider as zoom } from '@file-viewer/core'
    window.renderers = { image, fallback }
    window.zoomFor = zoom
  `
  },
  bundle: true,
  format: 'iife',
  write: false,
  plugins: [browserCorePlugin(root)],
  logLevel: 'warning'
})

// A headless Chromium default hides scrollbars, masking the feedback loop.
const browser = await launchBrowserForTest(chromium, 'chromium', {
  ignoreDefaultArgs: ['--hide-scrollbars']
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setContent('<body></body>')
  await page.addScriptTag({ content: outputFiles[0].text })
  const results = await page.evaluate(async () => {
    const tick = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const cases = [
      [1196, 697, 2275, 1279],
      [1280, 751, 2275, 1279],
      [1280, 671, 2275, 1279],
      [1196, 697, 1600, 1200]
    ]
    return Promise.all(
      Object.entries(window.renderers).flatMap(([name, render]) =>
        cases.map(async ([width, height, photoWidth, photoHeight]) => {
          const container = document.body.appendChild(document.createElement('div'))
          const shadow = container.attachShadow({ mode: 'open' })
          shadow.appendChild(document.createElement('style')).textContent =
            '.image-viewer::-webkit-scrollbar { width: 15px; height: 15px }'
          const host = shadow.appendChild(document.createElement('div'))
          host.style.cssText =
            'position:absolute;left:0;top:0;width:' + width + 'px;height:' + height + 'px'
          const canvas = document.createElement('canvas')
          canvas.width = photoWidth
          canvas.height = photoHeight
          const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg'))
          const viewer = await render(await jpeg.arrayBuffer(), host, 'jpg')
          const root = host.querySelector('.image-viewer')
          const img = root.querySelector('.image-stage img')
          await img.decode()
          const zoom = window.zoomFor(root)
          const sample = async (count) => {
            for (let i = 0; i < 5; i++) await tick()
            const sizes = new Set()
            for (let i = 0; i < count; i++) {
              await tick()
              sizes.add([img.width, img.height, root.clientWidth, root.clientHeight].join('x'))
            }
            return [...sizes]
          }
          const initial = await sample(90)
          await zoom.setZoom(2)
          const manual = await sample(12)
          const scrollbar = root.offsetWidth - root.clientWidth
          await zoom.resetZoom()
          const reset = await sample(12)
          host.style.width = width - 33 + 'px'
          const resized = await sample(12)
          await zoom.fit({ mode: 'contain', source: 'api' })
          const explicit = await sample(12)
          const overflow = [
            root.scrollWidth - root.clientWidth,
            root.scrollHeight - root.clientHeight
          ]
          await viewer.unmount()
          container.remove()
          return {
            name,
            width,
            height,
            photoWidth,
            initial,
            manual,
            scrollbar,
            reset,
            resized,
            explicit,
            overflow
          }
        })
      )
    )
  })
  console.log(JSON.stringify({ browser: browser.version(), results, errors }))
  assert.deepEqual(errors, [])
  for (const result of results) {
    assert.equal(result.scrollbar, 15)
    for (const key of ['initial', 'manual', 'reset', 'resized', 'explicit']) {
      assert.equal(result[key].length, 1, result.name + ' ' + key + ' size oscillates')
    }
    assert.equal(Number(result.manual[0].split('x')[0]), result.photoWidth * 2)
    assert.deepEqual(result.initial, result.reset)
    assert.deepEqual(result.overflow, [0, 0])
  }
} finally {
  await browser.close()
}
