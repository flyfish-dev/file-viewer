import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { launchBrowserForTest } from '../../../packages/build-support/browser-test-launch.mjs'
import { startRegressionDemo } from './regression-demo-server.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const demo = await startRegressionDemo(root)
const fanSelector = '#demo-desktop-more'
const actionSelector = '.desktop-more-action'
const faceSelector = '.desktop-more-action-face'
const moreSelector = '[data-viewer-action="more"]'
const expectedLabels = ['Print now', 'Mask & print', 'Export rendered HTML', 'Watermark', 'Reset zoom', 'Integrate', 'Settings']
let browser

async function withSample(name, options, verify) {
  const page = await browser.newPage(options)
  const errors = []
  page.setDefaultTimeout(20_000)
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.goto(`${demo.origin}/?lang=en-US&sample=docx`)
    await page.locator('.docx-wrapper').first().waitFor({ state: 'visible' })
    await verify(page)
    assert.deepEqual(errors, [], `${name}: renderer or shell produced a runtime error`)
    console.log(`[desktop-more-fan] ${name} passed`)
  } finally {
    await page.close()
  }
}

async function openFan(page) {
  const trigger = page.locator(moreSelector)
  const menu = page.locator(fanSelector)
  const actions = menu.locator(actionSelector)
  await trigger.click()
  await actions.first().waitFor({ state: 'visible' })
  await menu.evaluate(async element => {
    // Give the browser a frame to start the new transitions before measuring.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})))
  })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
  assert.equal(await trigger.getAttribute('aria-controls'), await menu.getAttribute('id'))
  assert.equal(await menu.getAttribute('role'), 'menu')
  return { trigger, menu, actions }
}

async function verifyGeometry(page, { name, balanced }) {
  const { actions } = await openFan(page)
  assert.equal(await actions.count(), expectedLabels.length, `${name}: wrong action count for DOCX`)
  const layout = await page.evaluate(({ moreSelector, fanSelector, actionSelector, faceSelector }) => {
    const anchor = document.querySelector(moreSelector).getBoundingClientRect()
    const actions = [...document.querySelectorAll(`${fanSelector} ${actionSelector}`)].map(action => {
      const bounds = action.getBoundingClientRect()
      const radius = getComputedStyle(action.querySelector(faceSelector)).borderTopLeftRadius
      const x = bounds.left + bounds.width / 2
      const y = bounds.top + bounds.height / 2
      const hit = document.elementFromPoint(x, y)
      return {
        label: action.getAttribute('aria-label') || action.textContent.trim(),
        x,
        y,
        left: bounds.left,
        right: bounds.right,
        top: bounds.top,
        bottom: bounds.bottom,
        width: bounds.width,
        height: bounds.height,
        rounded: radius.endsWith('%') ? parseFloat(radius) >= 50 : parseFloat(radius) >= Math.min(bounds.width, bounds.height) / 2,
        hittable: action.disabled || action.contains(hit),
        hitTarget: hit?.closest('button, nav')?.getAttribute('class') || hit?.tagName
      }
    })
    return {
      width: innerWidth,
      height: innerHeight,
      anchor: { x: anchor.left + anchor.width / 2, y: anchor.top + anchor.height / 2, radius: anchor.width / 2 },
      obstacles: ['.immersive-right-toolbar', '.viewer-status-dock', '.rail-navigation', '.viewer-copy'].map(selector => {
        const { left, right, top, bottom } = document.querySelector(selector).getBoundingClientRect()
        return { selector, left, right, top, bottom }
      }),
      actions
    }
  }, { moreSelector, fanSelector, actionSelector, faceSelector })

  for (const action of layout.actions) {
    const label = `${name}/${action.label}`
    assert.ok(Math.abs(action.width - action.height) <= 1 && action.rounded, `${label}: action should be circular`)
    assert.ok(action.width >= 40, `${label}: action target collapsed to ${action.width}px`)
    assert.ok(action.left >= 0 && action.right <= layout.width && action.top >= 0 && action.bottom <= layout.height,
      `${label}: action leaves the viewport: ${JSON.stringify(action)}`)
    const anchorDistance = Math.hypot(action.x - layout.anchor.x, action.y - layout.anchor.y)
    assert.ok(anchorDistance >= action.width / 2 + layout.anchor.radius - 1, `${label}: action overlaps the More trigger`)
    for (const obstacle of layout.obstacles) {
      const nearestX = Math.min(obstacle.right, Math.max(obstacle.left, action.x))
      const nearestY = Math.min(obstacle.bottom, Math.max(obstacle.top, action.y))
      assert.ok(Math.hypot(action.x - nearestX, action.y - nearestY) >= action.width / 2 - 1,
        `${label}: action overlaps ${obstacle.selector}`)
    }
    assert.ok(action.hittable, `${label}: ${action.hitTarget} intercepts the action center`)
  }
  for (const [index, item] of layout.actions.entries()) {
    for (const other of layout.actions.slice(index + 1)) {
      assert.ok(Math.hypot(item.x - other.x, item.y - other.y) >= (item.width + other.width) / 2 - 1,
        `${name}: ${item.label} overlaps ${other.label}`)
    }
  }
  const xs = layout.actions.map(action => action.x)
  const ys = layout.actions.map(action => action.y)
  const diameter = Math.min(...layout.actions.map(action => action.width))
  const chords = layout.actions.slice(1).map((action, index) => (
    Math.hypot(action.x - layout.actions[index].x, action.y - layout.actions[index].y)
  ))
  const shortestChord = Math.min(...chords)
  assert.ok(Math.max(...xs) - Math.min(...xs) >= diameter * 0.8, `${name}: fan lost near and far positions`)
  assert.ok(Math.max(...ys) - Math.min(...ys) >= diameter * 2, `${name}: fan lost its vertical spread`)
  assert.ok(Math.max(...chords) <= shortestChord * 1.35, `${name}: fan button spacing is uneven: ${chords.join(', ')}`)
  if (balanced) {
    const first = layout.actions[0]
    const last = layout.actions.at(-1)
    const dockTop = layout.obstacles.find(obstacle => obstacle.selector === '.viewer-status-dock').top
    const bottomReach = Math.min(diameter * 3.1, dockTop - layout.anchor.y - diameter / 2 - 12)
    assert.ok(first.x < layout.anchor.x - diameter / 2 && first.y < layout.anchor.y - diameter / 2,
      `${name}: arc should start above and to the left of More`)
    assert.ok(last.y >= layout.anchor.y + bottomReach && Math.abs(last.x - layout.anchor.x) < diameter * 1.25,
      `${name}: arc should use the space directly below More; last=${JSON.stringify(last)}, anchor=${JSON.stringify(layout.anchor)}`)
  } else {
    assert.ok(xs.every(x => x < layout.anchor.x), `${name}: a short-window action left the lower-left safe region`)
  }
}

async function verifyTransitionMotion(page, reducedMotion) {
  const transitions = await page.evaluate(async ({ moreSelector, fanSelector, actionSelector, faceSelector }) => {
    const trigger = document.querySelector(moreSelector)
    const menu = document.querySelector(fanSelector)
    const actions = [...menu.querySelectorAll(actionSelector)]
    const visibleLayers = [menu, ...actions, ...menu.querySelectorAll(faceSelector)]
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))

    function circle(element) {
      const box = element.getBoundingClientRect()
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width }
    }

    function inspectEndpoints(action, transition) {
      const { duration, delay } = transition.effect.getTiming()
      const playingTime = transition.currentTime ?? 0
      transition.pause()
      transition.currentTime = delay
      const start = circle(action)
      transition.currentTime = delay + duration - 0.01
      const end = circle(action)
      transition.currentTime = playingTime
      transition.play()
      return { duration, delay, start, end }
    }

    async function observeToggle() {
      const timings = Array(actions.length).fill(null)
      let minOpacity = 1
      let opacityTransition = false
      trigger.click()
      // Observe actual transform transitions while the controls are moving.
      for (let frame = 0; frame < 8; frame += 1) {
        await nextFrame()
        for (const element of visibleLayers) {
          minOpacity = Math.min(minOpacity, Number(getComputedStyle(element).opacity))
          opacityTransition ||= element.getAnimations().some(animation => animation.transitionProperty === 'opacity')
        }
        for (const [index, action] of actions.entries()) {
          if (timings[index]) continue
          const transition = action.getAnimations().find(animation => animation.transitionProperty === 'transform')
          if (transition) timings[index] = inspectEndpoints(action, transition)
        }
      }
      await Promise.all(menu.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})))
      await nextFrame()
      return { timings, minOpacity, opacityTransition, anchor: circle(trigger) }
    }

    return { enter: await observeToggle(), leave: await observeToggle() }
  }, { moreSelector, fanSelector, actionSelector, faceSelector })

  for (const [phase, { timings, minOpacity, opacityTransition, anchor }] of Object.entries(transitions)) {
    assert.ok(!opacityTransition && minOpacity >= 0.99, `${phase} fades the fan instead of only scaling it`)
    if (reducedMotion) {
      assert.ok(timings.every(timing => !timing || timing.duration === 0), `Reduced motion interpolated fan ${phase}`)
      continue
    }
    assert.ok(timings.every(timing => timing?.duration > 0), `${phase} did not animate all fan actions`)
    for (const timing of timings) {
      const collapsed = phase === 'enter' ? timing.start : timing.end
      const expanded = phase === 'enter' ? timing.end : timing.start
      assert.ok(Math.hypot(collapsed.x - anchor.x, collapsed.y - anchor.y) <= 3,
        `${phase} does not scale from the More button center: ${JSON.stringify({ collapsed, anchor })}`)
      assert.ok(expanded.width >= 40 && collapsed.width < expanded.width * 0.35,
        `${phase} does not visibly scale the action: ${JSON.stringify({ collapsed, expanded })}`)
    }
  }
  if (!reducedMotion) {
    const { enter, leave } = transitions
    assert.ok(enter.timings[0].delay < enter.timings.at(-1).delay, 'Fan no longer staggers outward')
    assert.ok(leave.timings[0].delay > leave.timings.at(-1).delay, 'Fan no longer staggers back into More')
  }
  assert.equal(await page.locator(moreSelector).getAttribute('aria-expanded'), 'false')
}

async function checkClosed({ trigger, menu, actions }, restoreFocus = true) {
  await (actions ? actions.first() : menu).waitFor({ state: 'hidden' })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  if (restoreFocus) assert.ok(await trigger.evaluate(element => element === document.activeElement), 'More did not regain focus')
}

async function assertFocused(item) {
  assert.ok(await item.evaluate(element => element === document.activeElement), 'Expected the current menu action to have focus')
}

async function assertTooltip(item, expected, visible) {
  const tooltip = item.locator('.desktop-more-tooltip')
  assert.equal(await tooltip.textContent(), expected)
  await tooltip.evaluate(async (element, visible) => {
    const deadline = performance.now() + 2_000
    do {
      const style = getComputedStyle(element)
      if ((style.visibility === 'visible' && style.display !== 'none') === visible) return
      await new Promise(resolve => requestAnimationFrame(resolve))
    } while (performance.now() < deadline)
    throw new Error(`Tooltip did not ${visible ? 'appear' : 'hide'}`)
  }, visible)
}

async function readHoverState(item) {
  return item.locator(faceSelector).evaluate(async element => {
    const transitions = element.getAnimations({ subtree: true }).filter(animation => (
      ['transform', 'scale', 'translate', 'rotate'].includes(animation.transitionProperty)
    ))
    await Promise.all(transitions.map(animation => animation.finished.catch(() => {})))
    const transforms = [element, ...element.querySelectorAll('svg')].map(target => {
      const { transform, scale, translate, rotate } = getComputedStyle(target)
      return { transform, scale, translate, rotate }
    })
    return { transforms, animated: transitions.some(animation => animation.effect.getTiming().duration > 0) }
  })
}

async function verifyInteractions(page) {
  // A wide DOCX at 100% exposes a genuine disabled reset action between enabled items.
  const resetZoom = page.locator('[data-demo-zoom-action="reset"]')
  if (await resetZoom.isEnabled()) await resetZoom.click()
  let fan = await openFan(page)
  const { trigger, menu } = fan
  for (const label of expectedLabels) {
    const role = label === 'Watermark' ? 'menuitemcheckbox' : 'menuitem'
    assert.equal(await menu.getByRole(role, { name: label, exact: true }).count(), 1, `Menu action ${label} needs an accessible name`)
  }
  const settings = menu.getByRole('menuitem', { name: 'Settings', exact: true })
  assert.equal(await settings.getAttribute('data-viewer-action'), 'settings')
  await assertTooltip(settings, 'Settings', false)
  const beforeHover = await readHoverState(settings)
  await settings.hover()
  const hovered = await readHoverState(settings)
  assert.ok(hovered.animated, 'Hover no longer animates the action face or glyph')
  assert.notDeepEqual(hovered.transforms, beforeHover.transforms, 'Hover no longer moves or scales the action')
  await assertTooltip(settings, 'Settings', true)
  const coveredActions = await settings.locator('.desktop-more-tooltip').evaluate(async (tooltip, actionSelector) => {
    await Promise.all(tooltip.getAnimations().map(animation => animation.finished.catch(() => {})))
    const bounds = tooltip.getBoundingClientRect()
    const item = tooltip.closest(actionSelector)
    return [...item.parentElement.querySelectorAll(actionSelector)].filter(action => {
      if (action === item) return false
      const box = action.getBoundingClientRect()
      const centerX = box.left + box.width / 2
      const centerY = box.top + box.height / 2
      const nearestX = Math.min(bounds.right, Math.max(bounds.left, centerX))
      const nearestY = Math.min(bounds.bottom, Math.max(bounds.top, centerY))
      return Math.hypot(centerX - nearestX, centerY - nearestY) < box.width / 2 - 1
    }).map(action => action.getAttribute('aria-label'))
  }, actionSelector)
  assert.deepEqual(coveredActions, [], 'The Settings tooltip covers another action')
  await page.mouse.move(16, 400)
  assert.deepEqual((await readHoverState(settings)).transforms, beforeHover.transforms, 'The action did not settle after hover')
  await assertTooltip(settings, 'Settings', false)

  const disabled = menu.getByRole('menuitem', { name: 'Reset zoom', exact: true })
  assert.ok(await disabled.isDisabled(), 'Reset zoom needs to be disabled at the default scale for keyboard coverage')
  await disabled.hover()
  await assertTooltip(disabled, 'Reset zoom', true)
  assert.equal(await disabled.evaluate(element => getComputedStyle(element).opacity), '1', 'Disabled styling dims the tooltip itself')
  await page.mouse.move(16, 400)
  const enabled = menu.locator(`${actionSelector}:enabled`)
  const count = await enabled.count()
  await assertFocused(enabled.first())
  await page.keyboard.press('End')
  await assertFocused(enabled.last())
  await assertTooltip(settings, 'Settings', true)
  await page.keyboard.press('ArrowDown')
  for (let index = 0; index < count; index += 1) {
    await assertFocused(enabled.nth(index))
    await page.keyboard.press('ArrowDown')
  }
  for (let index = count - 1; index >= 0; index -= 1) {
    await page.keyboard.press('ArrowUp')
    await assertFocused(enabled.nth(index))
  }
  await page.keyboard.press('End')
  await page.keyboard.press('Home')
  await assertFocused(enabled.first())
  await page.keyboard.press('ArrowLeft')
  await assertFocused(enabled.nth(1))
  await page.keyboard.press('ArrowRight')
  await assertFocused(enabled.first())
  await page.keyboard.press('Escape')
  await checkClosed(fan)

  fan = await openFan(page)
  await trigger.click()
  await checkClosed(fan)
  fan = await openFan(page)
  await page.mouse.click(16, 400)
  await checkClosed(fan, false)
  fan = await openFan(page)
  const watermark = menu.getByRole('menuitemcheckbox', { name: 'Watermark' })
  const checked = await watermark.getAttribute('aria-checked')
  await watermark.click()
  await checkClosed(fan)
  fan = await openFan(page)
  assert.notEqual(await watermark.getAttribute('aria-checked'), checked)
  await watermark.click()
  await checkClosed(fan)
  fan = await openFan(page)
  assert.equal(await watermark.getAttribute('aria-checked'), checked)
  await settings.click()
  const settingsDialog = page.getByRole('dialog', { name: 'Preview settings' })
  await settingsDialog.waitFor({ state: 'visible' })
  await checkClosed(fan, false)
  await settingsDialog.getByRole('button', { name: 'Close preview settings' }).click()
  await settingsDialog.waitFor({ state: 'hidden' })
  await assertFocused(trigger)
}

async function verifyDarkReducedMotion(page) {
  const shell = page.locator('.demo-shell')
  await page.locator('.immersive-right-toolbar > button[data-tooltip="Theme"]').click()
  assert.equal(await shell.getAttribute('data-demo-theme'), 'dark')
  const duration = await page.locator(`${moreSelector} .demo-more-glyph svg`).first().evaluate(element => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) throw new Error('Reduced motion was not active')
    return Math.max(...getComputedStyle(element).transitionDuration.split(',').map(ms => (
      ms.trim().endsWith('ms') ? parseFloat(ms) : parseFloat(ms) * 1_000
    )))
  })
  assert.ok(duration < 1, `Reduced motion kept ${duration}ms of icon animation`)
  await verifyTransitionMotion(page, true)
  await verifyGeometry(page, { name: 'dark reduced motion', balanced: true })
  const surface = await page.locator(`${fanSelector} ${faceSelector}`).first().evaluate(element => getComputedStyle(element).backgroundColor)
  const channels = surface.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)?.slice(1).map(Number)
  assert.ok(channels?.every(channel => channel < 128), `Dark fan has a light button surface: ${surface}`)
  const menu = page.locator(fanSelector)
  const settings = menu.getByRole('menuitem', { name: 'Settings', exact: true })
  const beforeHover = await readHoverState(settings)
  await settings.hover()
  const hovered = await readHoverState(settings)
  assert.equal(hovered.animated, false, 'Reduced motion animated the hovered action')
  assert.deepEqual(hovered.transforms, beforeHover.transforms, 'Reduced motion should keep the hovered action still')
  await assertTooltip(settings, 'Settings', true)
  await page.keyboard.press('Escape')
  await checkClosed({ trigger: page.locator(moreSelector), menu, actions: menu.locator(actionSelector) })
}

async function verifyMobileDrawer(page) {
  const trigger = page.locator('.mobile-more-trigger')
  const drawer = page.locator('#demo-mobile-more')
  await trigger.tap()
  await drawer.waitFor({ state: 'visible' })
  assert.equal(await drawer.getAttribute('role'), 'dialog')
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
  assert.equal(await page.locator(`${fanSelector} ${actionSelector}`).first().isVisible(), false, 'Mobile should keep its drawer')
  assert.ok(await drawer.locator('[data-viewer-action="settings"]').isVisible())
  const bounds = await drawer.boundingBox()
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390, 'Mobile drawer leaves the viewport')
  await trigger.tap()
  await checkClosed({ trigger, menu: drawer })
}

try {
  browser = await launchBrowserForTest(chromium, 'chromium')
  await withSample('1280px geometry and stagger', { viewport: { width: 1280, height: 800 } }, async page => {
    await verifyTransitionMotion(page, false)
    await verifyGeometry(page, { name: '1280px geometry', balanced: true })
  })
  await withSample('721px desktop boundary', { viewport: { width: 721, height: 800 } }, page => (
    verifyGeometry(page, { name: '721px desktop boundary', balanced: true })
  ))
  await withSample('keyboard, tooltips and dismissal', { viewport: { width: 1280, height: 800 } }, verifyInteractions)
  await withSample('dark reduced motion', { viewport: { width: 1024, height: 600 }, reducedMotion: 'reduce' }, verifyDarkReducedMotion)
  await withSample('390px mobile drawer', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, verifyMobileDrawer)
  await withSample('short 721×360 desktop', { viewport: { width: 721, height: 360 } }, page => (
    verifyGeometry(page, { name: 'short 721×360 desktop', balanced: false })
  ))
} finally {
  await browser?.close()
  await demo.close()
}
