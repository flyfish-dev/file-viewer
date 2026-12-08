import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { launchBrowserForTest } from '../../../packages/build-support/browser-test-launch.mjs'
import { startRegressionDemo } from './regression-demo-server.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const demo = await startRegressionDemo(root)
const desktopMore = '[data-viewer-action="more"]'
const desktopFan = '#demo-desktop-more'
const mobileMore = '.mobile-more-trigger'
const mobileDrawer = '#demo-mobile-more'
const zoomMeter = '[data-demo-zoom-action="reset"]'
const searchPopup = '.viewer-search-popover'
const scrollRoot = '.viewport [data-viewer-scroll-root="true"]'
let browser

async function withDemo(name, verify, { sample = 'docx', locale = 'en-US', pageOptions = {} } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', ...pageOptions })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(15_000)
  try {
    await page.goto(`${demo.origin}/?lang=${locale}&sample=${sample}`)
    await page.locator(sample === 'pdf' ? '.pdfViewer canvas' : '.docx-wrapper').first().waitFor({ state: 'visible' })
    await verify(page)
    assert.deepEqual(errors, [], `${name}: unexpected runtime error`)
    console.log(`[demo-settings-interactions] ${name} passed`)
  } finally {
    await page.close()
  }
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const tab = (scope, name) => scope.getByRole('tab', { name, exact: true })
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const settingsDialog = page => page.getByRole('dialog', { name: 'Preview settings', exact: true })

async function openSettings(page, mobile = false) {
  await page.locator(mobile ? mobileMore : desktopMore).click()
  await page.locator(`${mobile ? mobileDrawer : desktopFan} [data-viewer-action="settings"]`).click()
  const dialog = settingsDialog(page)
  await dialog.waitFor({ state: 'visible' })
  return dialog
}

async function closeSettings(dialog, action = 'Apply settings') {
  await button(dialog, action).click()
  await dialog.waitFor({ state: 'hidden' })
}

const settingGroup = (dialog, name) => dialog.getByRole('group', { name, exact: true })

async function densityGeometry(page) {
  return page.evaluate(() => [
    ['.rail-navigation', 'paddingLeft'],
    ['.immersive-right-toolbar', 'paddingTop'],
    ['.viewer-status-dock', 'columnGap']
  ].map(([selector, property]) => parseFloat(getComputedStyle(document.querySelector(selector))[property])))
}

async function readViewerSurfaces(page) {
  const color = selector => page.locator(selector).evaluate(element => getComputedStyle(element).backgroundColor)
  return Promise.all([color('.viewport [part~="shell"]'), color(scrollRoot)])
}

const clearColor = color => color === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(color)
const zoom = async page => (await page.locator(zoomMeter).textContent()).trim()

async function verifyDisplaySettings(page) {
  const shell = page.locator('.demo-shell')
  const viewerShell = page.locator('.viewport [part~="shell"]')
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.trim().endsWith('%'), zoomMeter)
  const baselineDensity = await densityGeometry(page)
  assert.ok(await page.locator(zoomMeter).isDisabled(), 'DOCX should initially be at its renderer-default zoom')

  let dialog = await openSettings(page)
  await button(settingGroup(dialog, 'Interface density'), 'Compact').click()
  assert.equal(await shell.getAttribute('data-demo-density'), 'comfortable', 'The draft changed the shell before Apply')
  assert.deepEqual(await densityGeometry(page), baselineDensity)
  await closeSettings(dialog, 'Cancel')

  dialog = await openSettings(page)
  assert.equal(await button(settingGroup(dialog, 'Interface density'), 'Comfortable').getAttribute('aria-pressed'), 'true')
  await button(settingGroup(dialog, 'Interface density'), 'Compact').click()
  await closeSettings(dialog)
  assert.equal(await shell.getAttribute('data-demo-density'), 'compact')
  assert.equal(await viewerShell.getAttribute('data-viewer-density'), 'compact')
  assert.ok((await densityGeometry(page)).every((size, index) => size < baselineDensity[index]), 'Compact did not tighten all three shell control groups')
  const railHitTarget = await button(page.locator('.immersive-right-toolbar'), 'Document search').boundingBox()
  assert.ok(railHitTarget && railHitTarget.width >= 44 && railHitTarget.height >= 44, 'Compact affected the 44px rail hit target')

  assert.ok((await readViewerSurfaces(page)).every(clearColor), 'Immersive background did not start transparent')
  const documentScroller = page.locator('.viewport .docx-fit-viewer')
  const scrollY = await documentScroller.evaluate(element => {
    element.scrollTop = 240
    return element.scrollTop
  })
  assert(scrollY > 0, 'DOCX needs a scrollable surface for position coverage')
  dialog = await openSettings(page)
  await button(settingGroup(dialog, 'Outside-page background'), 'Format default').click()
  await button(dialog, 'Toggle watermark').click()
  await dialog.getByRole('textbox', { name: 'Watermark text', exact: true }).fill('Review sample')
  await closeSettings(dialog)
  assert.ok((await readViewerSurfaces(page)).every(color => !clearColor(color)), 'Format default remained transparent')
  assert.equal(await documentScroller.evaluate(element => element.scrollTop), scrollY, 'Surface settings moved the document')
  const watermark = page.locator('.viewport [part~="watermark"]')
  await watermark.waitFor({ state: 'visible' })
  const backgroundImage = await watermark.evaluate(element => getComputedStyle(element).backgroundImage)
  assert.match(decodeURIComponent(backgroundImage), /Review sample/, 'Rendered watermark ignored its text setting')

  dialog = await openSettings(page)
  await button(settingGroup(dialog, 'Theme mode'), 'Dark').click()
  await closeSettings(dialog)
  assert.equal(await shell.getAttribute('data-demo-theme'), 'dark')
  assert.equal(await viewerShell.getAttribute('data-viewer-theme'), 'dark')
  await page.locator('.docx-fit-viewer[data-docx-dark-mode="true"] .docx-wrapper').first().waitFor({ state: 'visible' })
  // Authored colors are re-rendered on theme changes. Wait for restored view position.
  await page.waitForFunction(previous => {
    const host = document.querySelector('.viewport .file-viewer-vue3-shadow-host')
    const current = host?.shadowRoot?.querySelector('.docx-fit-viewer')?.scrollTop
    return Math.abs(current - previous) <= 1
  }, scrollY)

  const originalViewer = await viewerShell.elementHandle()
  const originalWordSurface = await page.locator('.docx-wrapper').first().elementHandle()
  dialog = await openSettings(page)
  await tab(dialog, 'Format options').click()
  await combo(dialog, 'Current format').selectOption('pdf')
  await combo(dialog, 'Initial rotation').selectOption('90')
  await closeSettings(dialog)
  assert.ok(await originalViewer.evaluate(element => element.isConnected), 'An inactive PDF setting remounted the DOCX viewer')
  assert.ok(await originalWordSurface.evaluate(element => element.isConnected), 'An inactive PDF setting replaced the DOCX surface')
  assert.equal(await documentScroller.evaluate(element => element.scrollTop), scrollY, 'An inactive PDF setting moved the DOCX')

  dialog = await openSettings(page)
  assert.equal(await combo(dialog, 'Initial rotation').inputValue(), '90', 'The inactive PDF option was not saved')
  await closeSettings(dialog, 'Cancel')

  const baselineZoom = await zoom(page)
  dialog = await openSettings(page)
  await tab(dialog, 'Display').click()
  const fit = combo(dialog, 'Fit mode')
  const minimum = dialog.getByRole('spinbutton', { name: 'Minimum', exact: true })
  const padding = dialog.getByRole('slider', { name: 'Page padding', exact: true })
  assert.ok(await combo(dialog, 'Responsive fit').isDisabled() && await minimum.isDisabled() && await padding.isDisabled())
  await fit.selectOption('contain')
  assert.ok(await combo(dialog, 'Responsive fit').isEnabled() && await minimum.isEnabled() && await padding.isEnabled())
  await minimum.fill('0.01')
  assert.equal(await minimum.evaluate(input => input.validity.rangeUnderflow), true)
  await tab(dialog, 'Format options').click()
  assert.equal(await tab(dialog, 'Display').getAttribute('aria-selected'), 'true', 'Invalid input was lost on tab switch')
  await minimum.fill('')
  assert.equal(await minimum.evaluate(input => input.validity.valueMissing), true)
  await button(dialog, 'Apply settings').click()
  assert.ok(await dialog.isVisible(), 'An invalid fit number was applied')
  assert.equal(await zoom(page), baselineZoom)
  await minimum.fill('0.1')
  await closeSettings(dialog)
  await page.waitForFunction(({ selector, baseline }) => {
    const rendered = document.querySelector(selector)?.textContent.trim()
    return rendered?.endsWith('%') && rendered !== baseline
  }, { selector: zoomMeter, baseline: baselineZoom })

  dialog = await openSettings(page)
  await combo(dialog, 'Fit mode').selectOption('default')
  await closeSettings(dialog)
  await page.waitForFunction(({ selector, zoom }) => document.querySelector(selector)?.textContent.trim() === zoom,
    { selector: zoomMeter, zoom: baselineZoom })

  await page.locator('.rail-nav-button--link').click()
  const sourceUrl = page.locator('#preview-url')
  await sourceUrl.fill('/example/en/prince-sample.pdf')
  await sourceUrl.press('Enter')
  await page.locator('.pdfViewer canvas').first().waitFor({ state: 'visible' })
  assert.equal(await page.locator('.pdf-rotation-meter').textContent(), '90°', 'The saved PDF setting did not apply when the format became active')
}

async function verifyToolbarSettings(page, mobile = false) {
  const drawer = page.locator(mobileDrawer)
  const fan = page.locator(desktopFan)
  const previewSearch = page.locator(searchPopup)
  if (mobile) await verifyTouchFeedback(page)
  else {
    await page.keyboard.press('Control+f')
    await previewSearch.waitFor({ state: 'visible' })
    await page.keyboard.press('Escape')
    await previewSearch.waitFor({ state: 'hidden' })
  }

  let dialog = await openSettings(page, mobile)
  await tab(dialog, 'Toolbar & search').click()
  await button(dialog, 'Enable document search').click()
  for (const name of ['Search', 'Case sensitive', 'Whole word']) assert.ok(await button(dialog, name).isDisabled(), name)
  assert.ok(await dialog.getByRole('spinbutton', { name: 'Maximum matches', exact: true }).isDisabled())
  for (const name of ['Zoom', 'Download', 'Print', 'HTML export']) await button(dialog, name).click()
  if (!mobile) {
    assert.equal(await page.locator('.viewer-zoom-controls').count(), 1, 'The draft hid zoom before Apply')
    assert.equal(await page.locator('.immersive-right-toolbar [data-tooltip="Search"]').count(), 1, 'The draft hid search before Apply')
  }
  await closeSettings(dialog)

  if (mobile) {
    await page.locator(mobileMore).tap()
    await drawer.waitFor({ state: 'visible' })
    for (const name of ['Search this document', 'Zoom in', 'Zoom out', 'Download', 'Print now', 'Mask & print', 'HTML']) {
      assert.equal(await button(drawer, name).count(), 0, `Mobile drawer kept ${name}`)
    }
    assert.equal(await combo(drawer, 'Fit mode').count(), 0, 'Mobile drawer kept the fit control when Zoom was off')
    await page.locator(mobileMore).tap()
    await drawer.waitFor({ state: 'hidden' })
  } else {
    assert.equal(await page.locator('.viewer-zoom-controls').count(), 0)
    assert.equal(await page.locator('.immersive-right-toolbar [data-tooltip="Search"]').count(), 0)
    assert.equal(await page.locator('.immersive-right-toolbar [data-tooltip="Download"]').count(), 0)
    await page.keyboard.press('Control+f')
    assert.equal(await previewSearch.count(), 0, 'Disabled document search still handled the shortcut')
    await page.locator(desktopMore).click()
    await fan.locator('[data-viewer-action="settings"]').waitFor({ state: 'visible' })
    for (const action of ['print-direct', 'print-mask', 'export-html', 'reset-zoom']) {
      assert.equal(await fan.locator(`[data-viewer-action="${action}"]`).count(), 0, `Desktop fan kept ${action}`)
    }
    await page.keyboard.press('Escape')
  }

  dialog = await openSettings(page, mobile)
  await button(dialog, 'Reset defaults').click()
  assert.equal(await button(dialog, 'Search').getAttribute('aria-pressed'), 'true')
  await closeSettings(dialog)
  if (mobile) {
    await page.locator(mobileMore).tap()
    await combo(drawer, 'Fit mode').waitFor({ state: 'visible' })
    await button(drawer, 'Zoom in').waitFor({ state: 'visible' })
    await verifyMobileDrawerGeometry(drawer)
    await verifyCompactFitActions(page, drawer, 'Fit mode', 'Zoom out', 'Fit view')
  } else {
    assert.equal(await page.locator('.viewer-zoom-controls').count(), 1)
    await page.locator('.immersive-right-toolbar [data-tooltip="Search"]').waitFor({ state: 'visible' })
  }
}

async function verifyMobileDrawerGeometry(drawer) {
  const layout = await drawer.evaluate(async panel => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.all(panel.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})))
    const rectangle = element => element.getBoundingClientRect().toJSON()
    return {
      width: innerWidth,
      panel: rectangle(panel),
      horizontalOverflow: panel.scrollWidth - panel.clientWidth,
      groupGap: parseFloat(getComputedStyle(panel).rowGap),
      groups: ['source', 'zoom', 'tool', 'settings'].map(name => {
        const group = panel.querySelector(`.mobile-action-${name}-grid`)
        const style = getComputedStyle(group)
        return {
          name,
          height: rectangle(group).height,
          columns: style.gridTemplateColumns.split(/\s+/).filter(size => parseFloat(size) > 0).length,
          gap: parseFloat(style.columnGap),
          rowGap: parseFloat(style.rowGap),
          controls: [...group.querySelectorAll(':scope > button, :scope > .mobile-fit-control > select')].map(control => {
            const label = control.querySelector('span')
            return {
              caption: control.getAttribute('aria-label') || control.textContent.trim(),
              ...rectangle(control),
              clipped: control.scrollWidth > control.clientWidth + 1 || control.scrollHeight > control.clientHeight + 1 ||
                (label && label.scrollWidth > label.clientWidth + 1)
            }
          })
        }
      })
    }
  })
  assert.ok(layout.panel.left >= 0 && layout.panel.right <= layout.width && layout.horizontalOverflow <= 1)
  assert.equal(layout.groupGap, 12)
  for (const [index, group] of layout.groups.entries()) {
    const count = [3, 5, 6, 3][index]
    const columns = group.name === 'zoom' ? 5 : 3
    const minHeight = group.name === 'zoom' ? 52 : 60
    assert.equal(group.controls.length, count, `${group.name} is missing drawer actions`)
    assert.equal(group.columns, columns, `${group.name} does not use ${columns} columns`)
    assert.ok(group.gap === 8 && group.rowGap === 8, `${group.name} has inconsistent spacing`)
    const widths = group.controls.map(control => control.width)
    const heights = group.controls.map(control => control.height)
    assert.ok(Math.max(...widths) - Math.min(...widths) < 1, `${group.name} has uneven column widths`)
    assert.ok(Math.max(...heights) - Math.min(...heights) < 1, `${group.name} has uneven control heights`)
    for (const control of group.controls) {
      assert.ok(control.width >= 44 && control.height >= minHeight && !control.clipped, `${control.caption} is cramped in the drawer`)
      assert.ok(control.left >= layout.panel.left && control.right <= layout.panel.right, `${control.caption} leaves the drawer`)
    }
  }
  const zoom = layout.groups.find(group => group.name === 'zoom')
  assert.ok(zoom.controls.every(control => Math.abs(control.top - zoom.controls[0].top) < 1), 'Fit and zoom no longer share one row')
  const elements = layout.groups.flatMap(group => group.controls)
  for (const [index, first] of elements.entries()) {
    for (const second of elements.slice(index + 1)) {
      const overlapWidth = Math.min(first.right, second.right) - Math.max(first.left, second.left)
      const overlapHeight = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top)
      assert.ok(overlapWidth <= 1 || overlapHeight <= 1, `${first.caption} overlaps ${second.caption}`)
    }
  }
  console.log(`[demo-settings-interactions] ${layout.width}px drawer: ${Math.round(layout.panel.height)}px total, ${Math.round(zoom.height)}px fit/zoom row`)
}

async function verifyCompactFitActions(page, drawer, fitName, zoomOutName, applyFitName) {
  const picker = combo(drawer, fitName)
  const availableModes = await picker.locator('option').evaluateAll(options => options.map(option => option.value))
  assert.deepEqual(availableModes, ['default', 'auto', 'contain', 'width', 'height', 'cover', 'actual', 'scale-down'])
  const icons = drawer.locator('.mobile-fit-control > span > svg')
  assert.equal(await icons.count(), 2, 'Fit is missing its icon or dropdown chevron')
  for (const icon of await icons.all()) assert.ok(await icon.isVisible())

  async function waitForScale(predicate) {
    await page.waitForFunction(predicate, `${mobileDrawer} .mobile-zoom-reset span`)
  }

  await picker.selectOption('actual')
  assert.equal(await picker.inputValue(), 'actual')
  await waitForScale(selector => parseFloat(document.querySelector(selector)?.textContent) === 100)
  await button(drawer, zoomOutName).tap()
  await drawer.waitFor({ state: 'hidden' })
  await page.locator(mobileMore).tap()
  await drawer.waitFor({ state: 'visible' })
  await waitForScale(selector => parseFloat(document.querySelector(selector)?.textContent) < 100)
  await button(drawer, applyFitName).tap()
  await drawer.waitFor({ state: 'hidden' })
  await page.locator(mobileMore).tap()
  await drawer.waitFor({ state: 'visible' })
  assert.equal(await picker.inputValue(), 'actual')
  await waitForScale(selector => parseFloat(document.querySelector(selector)?.textContent) === 100)
}

async function verifyPdfOptions(page) {
  const navigation = page.locator('.pdf-nav-pane')
  const rotation = page.locator('.pdf-rotation-meter')
  assert.equal(await navigation.isVisible(), false)
  assert.equal(await rotation.textContent(), '0°')

  let dialog = await openSettings(page)
  await tab(dialog, 'Format options').click()
  await button(dialog, 'Navigation panel').click()
  assert.ok(await button(dialog, 'Open navigation by default').isDisabled())
  assert.ok(await button(dialog, 'Page thumbnails').isDisabled())
  await closeSettings(dialog, 'Cancel')

  dialog = await openSettings(page)
  assert.ok(await button(dialog, 'Open navigation by default').isEnabled())
  await button(dialog, 'Open navigation by default').click()
  await combo(dialog, 'Initial rotation').selectOption('90')
  assert.equal(await rotation.textContent(), '0°', 'A PDF draft changed the live renderer before Apply')
  await closeSettings(dialog)
  await navigation.waitFor({ state: 'visible' })
  await page.locator('.pdfViewer canvas').first().waitFor({ state: 'visible' })
  assert.equal(await rotation.textContent(), '90°')

  dialog = await openSettings(page)
  await button(dialog, 'Navigation panel').click()
  await closeSettings(dialog)
  await page.locator('.pdfViewer canvas').first().waitFor({ state: 'visible' })
  await navigation.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.pdf-toolbar .pdf-panel-icon').count(), 0)
  assert.equal(await rotation.textContent(), '90°', 'Disabling navigation lost the current PDF rotation')
}

async function readMotion(locator) {
  return locator.evaluate(async element => {
    const transitions = element.getAnimations().filter(animation => (
      ['scale', 'translate', 'transform'].includes(animation.transitionProperty)
    ))
    await Promise.all(transitions.map(animation => animation.finished.catch(() => {})))
    const styles = getComputedStyle(element)
    return {
      scale: parseFloat(styles.scale) || 1,
      translate: styles.translate,
      focused: element.matches(':focus-visible'),
      focusRing: styles.outlineStyle !== 'none' && parseFloat(styles.outlineWidth) >= 2,
      animated: transitions.some(animation => animation.effect.getTiming().duration > 0)
    }
  })
}

async function verifyTouchFeedback(page) {
  const upload = page.locator('.mobile-entry-trigger').first()
  const box = await upload.boundingBox()
  assert.ok(box, 'Mobile source button is missing')
  const rest = await readMotion(upload)
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
    })
    await page.locator('.mobile-entry-trigger[data-demo-pressed]').waitFor({ state: 'attached' })
    const pressed = await readMotion(upload)
    assert.ok(pressed.scale < rest.scale && pressed.animated, 'Touch hold did not animate the source button')
  } finally {
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
    await session.detach()
  }
  assert.equal(await upload.getAttribute('data-demo-pressed'), null, 'Cancelled touch left the button pressed')
  assert.equal((await readMotion(upload)).scale, rest.scale)
}

async function verifyButtonFeedback(page, reduced = false) {
  const selectors = reduced
    ? ['.rail-nav-button--link']
    : ['.rail-nav-button--link', '.viewer-locale-trigger', '[data-demo-zoom-action="in"]']
  for (const selector of selectors) {
    const target = page.locator(selector)
    await page.mouse.move(12, 400)
    const rest = await readMotion(target)
    await target.hover()
    const hover = await readMotion(target)
    if (reduced) {
      assert.equal(hover.animated, false)
      assert.equal(hover.scale, rest.scale)
      assert.equal(hover.translate, rest.translate)
    } else {
      assert.ok(hover.scale > rest.scale && hover.animated, `${selector} no longer animates on hover`)
    }
    await page.mouse.down()
    const pressed = await readMotion(target)
    if (reduced) assert.equal(pressed.scale, rest.scale)
    else assert.ok(pressed.scale < rest.scale && pressed.animated, `${selector} no longer animates on press`)
    // Move out before releasing so this does not open a panel or change zoom.
    await page.mouse.move(12, 400)
    await page.mouse.up()
    assert.equal((await readMotion(target)).scale, rest.scale)
    await page.keyboard.press('Tab')
    await target.focus()
    const focus = await readMotion(target)
    assert.ok(focus.focused && focus.focusRing, `${selector} has no visible keyboard focus`)
    if (!reduced) assert.ok(focus.scale > rest.scale, `${selector} has no coordinated focus feedback`)
    await target.blur()
  }

  if (!reduced) {
    const link = page.locator('.rail-nav-button--link')
    await link.focus()
    const focused = await readMotion(link)
    await page.keyboard.down('Space')
    try {
      assert.equal(await link.getAttribute('data-demo-pressed'), '')
      const pressed = await readMotion(link)
      assert.ok(pressed.scale < focused.scale && pressed.animated, 'Space hold did not animate the focused button')
      assert.equal(await page.locator('#preview-url').count(), 0, 'Space triggered the button before release')
    } finally {
      await page.keyboard.up('Space')
    }
    await page.locator('#preview-url').waitFor({ state: 'visible' })
    assert.equal(await link.getAttribute('data-demo-pressed'), null)
    await page.keyboard.press('Escape')
    await page.locator('#preview-url').waitFor({ state: 'hidden' })
  }

  const disabled = page.locator(zoomMeter)
  assert.ok(await disabled.isDisabled(), 'The default-zoom reset control should be disabled')
  const rest = await readMotion(disabled)
  await disabled.hover()
  const hover = await readMotion(disabled)
  assert.equal(hover.animated, false)
  assert.equal(hover.scale, rest.scale)
  assert.equal(hover.translate, rest.translate)
}

try {
  browser = await launchBrowserForTest(chromium, 'chromium')
  await withDemo('desktop toolbar and search dependencies', verifyToolbarSettings)
  await withDemo('mobile drawer reflects applied preferences', page => verifyToolbarSettings(page, true), {
    pageOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
  })
  await withDemo('320px German mobile drawer spacing', async page => {
    const drawer = page.locator(mobileDrawer)
    await page.locator(mobileMore).tap()
    await drawer.waitFor({ state: 'visible' })
    await verifyMobileDrawerGeometry(drawer)
    await verifyCompactFitActions(page, drawer, 'Anpassungsmodus', 'Herauszoomen', 'Ansicht anpassen')
  }, { locale: 'de-DE', pageOptions: { viewport: { width: 320, height: 667 }, isMobile: true, hasTouch: true } })
  await withDemo('PDF rotation and navigation render correctly', verifyPdfOptions, { sample: 'pdf' })
  await withDemo('desktop button hover, press, focus and disabled states', verifyButtonFeedback)
  await withDemo('reduced motion retains focus without moving buttons', page => verifyButtonFeedback(page, true), {
    pageOptions: { reducedMotion: 'reduce' }
  })
  await withDemo('display settings apply to shell and document', verifyDisplaySettings)
} finally {
  await browser?.close()
  await demo.close()
}
