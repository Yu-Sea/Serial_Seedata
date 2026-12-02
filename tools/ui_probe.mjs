import { writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const args = Object.fromEntries(
  process.argv.slice(2).map((value) => {
    const [key, ...rest] = value.replace(/^--/, '').split('=')
    return [key, rest.join('=') || 'true']
  }),
)

const port = Number(args.port ?? 9223)
const mode = args.mode ?? 'plain'
const out = path.resolve(args.out ?? '.tmp/shots/probe.png')
const url = args.url ?? 'http://127.0.0.1:8800/'
const token = args.token ?? ''
const viewportWidth = Number(args.width ?? 1440)
const viewportHeight = Number(args.height ?? 900)
const deviceScale = Number(args.scale ?? 1)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function pages() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`)
      if (response.ok) {
        const list = await response.json()
        const page = list.find((item) => item.type === 'page')
        if (page) return page
      }
    } catch {
      // browser still starting
    }
    await sleep(250)
  }
  throw new Error('CDP page not found')
}

const page = await pages()
const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

let nextId = 1
const pending = new Map()
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (!message.id) return
  const waiter = pending.get(message.id)
  if (!waiter) return
  pending.delete(message.id)
  if (message.error) waiter.reject(new Error(message.error.message))
  else waiter.resolve(message.result)
})

function send(method, params = {}) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  return result.result?.value
}

async function waitFor(expression, timeout = 15000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return true
    await sleep(220)
  }
  throw new Error(`Timed out waiting for ${expression}`)
}

async function click(x, y) {
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  })
  await sleep(60)
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  })
}

async function screenshot(target) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  writeFileSync(target, Buffer.from(result.data, 'base64'))
  console.log(`saved ${target}`)
}

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: viewportWidth,
  height: viewportHeight,
  deviceScaleFactor: deviceScale,
  mobile: false,
})

if (mode === 'save-history') {
  const response = await fetch(`${url.replace(/\/$/, '')}/api/v1/live/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Desktop-Token': token },
    body: JSON.stringify({ name: 'PID 阶跃对照' }),
  })
  console.log('save', response.status, await response.text())
}

const target = token
  ? `${url.replace(/\/$/, '')}/?desktop_token=${encodeURIComponent(token)}#live`
  : `${url.replace(/\/$/, '')}/#live`
await send('Page.navigate', { url: target })
await sleep(1200)
await waitFor("Boolean(document.querySelector('.chart-stage'))", 20000)
await sleep(2200)

const chartRect = async () =>
  evaluate(`(() => {
    const el = document.querySelector('.chart-stage')
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })()`)

if (mode === 'range' || mode === 'triple') {
  const rect = await chartRect()
  await click(rect.x + rect.w * 0.38, rect.y + rect.h * 0.48)
  await sleep(450)
  await click(rect.x + rect.w * 0.67, rect.y + rect.h * 0.48)
  await sleep(700)
  if (mode === 'triple') {
    await click(rect.x + rect.w * 0.52, rect.y + rect.h * 0.48)
    await sleep(800)
    const state = await evaluate(`(() => {
      const panel = document.querySelector('.range-panel')
      return {
        waiting: Boolean(panel && panel.classList.contains('is-waiting')),
        text: panel ? panel.textContent : '',
      }
    })()`)
    console.log('triple-state', JSON.stringify(state))
  }
}

if (mode === 'legend-collapse') {
  await evaluate(`(() => {
    const button = document.querySelector('.legend-collapse')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(500)
}

if (mode === 'legend-drag') {
  const box = await evaluate(`(() => {
    const card = document.querySelector('.channel-legend')
    const head = card ? card.querySelector('.legend-head') : null
    if (!card || !head) return null
    const r = head.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
  if (box) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', buttons: 1, clickCount: 1 })
    for (let step = 1; step <= 5; step += 1) {
      await sleep(40)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x - step * 28, y: box.y + step * 16, button: 'left', buttons: 1 })
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x - 140, y: box.y + 80, button: 'left', buttons: 0, clickCount: 1 })
    await sleep(500)
  }
}

if (mode === 'range-drag') {
  const rect = await chartRect()
  await click(rect.x + rect.w * 0.38, rect.y + rect.h * 0.48)
  await sleep(450)
  await click(rect.x + rect.w * 0.67, rect.y + rect.h * 0.48)
  await sleep(700)
  const head = await evaluate(`(() => {
    const panel = document.querySelector('.range-panel')
    const node = panel ? panel.querySelector('.range-head') : null
    if (!node) return null
    const r = node.getBoundingClientRect()
    return { x: r.x + 48, y: r.y + r.height / 2 }
  })()`)
  if (head) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: head.x, y: head.y, button: 'left', buttons: 1, clickCount: 1 })
    for (let step = 1; step <= 5; step += 1) {
      await sleep(40)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: head.x - step * 24, y: head.y - step * 16, button: 'left', buttons: 1 })
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: head.x - 120, y: head.y - 80, button: 'left', buttons: 0, clickCount: 1 })
    await sleep(500)
  }
}

if (mode === 'detail-absolute' || mode === 'detail-percent') {
  await evaluate(`(() => {
    const button = [...document.querySelectorAll('.chart-head button')]
      .find((item) => item.textContent.includes('详细对比'))
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1000)
  if (mode === 'detail-absolute') {
    await evaluate(`(() => {
      const input = document.querySelector('.error-absolute input')
      if (input) input.click()
      return Boolean(input)
    })()`)
  } else {
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('.error-detail-controls button')]
        .find((item) => item.textContent.trim() === '比例')
      if (button) button.click()
      return Boolean(button)
    })()`)
  }
  await sleep(700)
}

if (mode === 'detail-hover') {
  await evaluate(`(() => {
    const button = [...document.querySelectorAll('.chart-head button')]
      .find((item) => item.textContent.includes('详细对比'))
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1000)
  const box = await evaluate(`(() => {
    const node = document.querySelector('.error-stage')
    if (!node) return null
    const r = node.getBoundingClientRect()
    return { x: r.x + r.width * 0.62, y: r.y + r.height * 0.45 }
  })()`)
  if (box) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, buttons: 0 })
    await sleep(500)
  }
  const hover = await evaluate(`(() => {
    const card = document.querySelector('.error-hover-card')
    return card ? card.textContent : ''
  })()`)
  console.log('error-hover', hover)
}

if (mode === 'detail-pan') {
  await evaluate(`(() => {
    const button = [...document.querySelectorAll('.chart-head button')]
      .find((item) => item.textContent.includes('详细对比'))
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1000)
  const before = await evaluate(`(() => {
    const node = document.querySelector('.chart-head .view-range')
    return node ? node.textContent : ''
  })()`)
  const box = await evaluate(`(() => {
    const node = document.querySelector('.error-stage')
    if (!node) return null
    const r = node.getBoundingClientRect()
    return { x: r.x + r.width * 0.5, y: r.y + r.height * 0.5 }
  })()`)
  if (box) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', buttons: 1, clickCount: 1 })
    for (let step = 1; step <= 5; step += 1) {
      await sleep(50)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + step * 28, y: box.y, button: 'left', buttons: 1 })
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + 140, y: box.y, button: 'left', buttons: 0, clickCount: 1 })
    await sleep(900)
  }
  const after = await evaluate(`(() => {
    const node = document.querySelector('.chart-head .view-range')
    return node ? node.textContent : ''
  })()`)
  console.log('detail-pan-view', before, '->', after)
}

if (mode === 'detail' || mode === 'detail-live') {
  if (mode === 'detail') {
    const rect = await chartRect()
    await click(rect.x + rect.w * 0.38, rect.y + rect.h * 0.48)
    await sleep(450)
    await click(rect.x + rect.w * 0.67, rect.y + rect.h * 0.48)
    await sleep(600)
  }
  await evaluate(`(() => {
    const button = [...document.querySelectorAll('.chart-head button')]
      .find((item) => item.textContent.includes('详细对比'))
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1400)
}

if (mode === 'space') {
  const box = await evaluate(`(() => {
    const el = document.querySelector('.chart-stage')
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width * 0.6, y: r.y + r.height * 0.5 }
  })()`)
  if (box) {
    await evaluate(`(() => {
      const el = document.querySelector('.chart-stage')
      const r = el.getBoundingClientRect()
      el.dispatchEvent(new WheelEvent('wheel', {
        deltaY: -420,
        clientX: r.left + r.width * 0.6,
        clientY: r.top + r.height * 0.5,
        bubbles: true,
        cancelable: true,
      }))
    })()`)
    await sleep(700)
  }
  const pressSpace = async () => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
    await sleep(40)
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
    await sleep(700)
  }
  const state = async () => evaluate(`(() => ({
    view: document.querySelector('.chart-head .view-range')?.textContent ?? '',
    follow: Boolean(document.querySelector('.follow-chip')),
  }))()`)
  const zoomed = await state()
  await pressSpace()
  const resumed = await state()
  await pressSpace()
  const paused = await state()
  console.log('space-state', JSON.stringify({ zoomed, resumed, paused }))
}

if (mode === 'split') {
  await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')]
    const button = buttons.find((item) => item.textContent.includes('历史对照'))
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(2200)
}

if (mode === 'history') {
  await evaluate("window.location.hash = '#history'")
  await sleep(2200)
}

if (mode === 'light') {
  await evaluate(`(() => {
    const button = document.querySelector('.rail-bottom button[aria-label*="浅色"]')
    if (button) button.click()
  })()`)
  await sleep(700)
}

if (mode === 'dark') {
  await evaluate(`(() => {
    const button = document.querySelector('.rail-bottom button[aria-label*="深色"]')
    if (button) button.click()
  })()`)
  await sleep(700)
}

if (mode === 'settings-lan-toggle') {
  await evaluate(`(() => {
    const button = document.querySelector('.rail-bottom button[aria-label="界面设置"]')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1000)
  const clicked = await evaluate(`(() => {
    const section = [...document.querySelectorAll('.settings-section')]
      .find((item) => item.textContent.includes('局域网共享'))
    const toggle = section ? section.querySelector('[role="switch"]') : null
    if (toggle) toggle.click()
    return Boolean(toggle)
  })()`)
  await sleep(2600)
  const state = await evaluate(`(() => {
    const section = [...document.querySelectorAll('.settings-section')]
      .find((item) => item.textContent.includes('局域网共享'))
    return {
      text: section ? section.textContent : '',
      url: section && section.querySelector('code') ? section.querySelector('code').textContent : '',
      error: document.querySelector('.lan-error') ? document.querySelector('.lan-error').textContent : '',
    }
  })()`)
  console.log('lan-toggle', clicked, JSON.stringify(state))
}

if (mode === 'drawer') {
  await evaluate(`(() => {
    const button = document.querySelector('.drawer-trigger')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1600)
}

if (mode === 'export') {
  await evaluate(`(() => {
    const button = document.querySelector('.action-cluster button[title*="导出"]')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(600)
}

if (mode === 'save') {
  await evaluate(`(() => {
    const button = document.querySelector('.action-cluster button[title*="保存到历史"]')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(600)
}

if (mode === 'export-confirm' || mode === 'save-confirm') {
  const trigger = mode === 'export-confirm' ? '导出' : '保存到历史'
  await evaluate(`(() => {
    const button = document.querySelector('.action-cluster button[title*="${trigger}"]')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(500)
  const confirmLabel = mode === 'export-confirm' ? '确认导出' : '确认保存'
  const clicked = await evaluate(`(() => {
    const button = [...document.querySelectorAll('.modal-panel button')]
      .find((item) => item.textContent.includes('${confirmLabel}'))
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1200)
  const state = await evaluate(`(() => ({
    modal: Boolean(document.querySelector('.modal-panel')),
    toast: document.querySelector('.toast-copy') ? document.querySelector('.toast-copy').textContent : '',
  }))()`)
  console.log(mode, clicked, JSON.stringify(state))
}

if (mode === 'split-drag') {
  await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')]
    const button = buttons.find((item) => item.textContent.includes('历史对照'))
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(1800)
  const divider = await evaluate(`(() => {
    const el = document.querySelector('.split-divider')
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
  if (divider) {
    await evaluate(`(() => {
      window.__splitMoves = []
      window.addEventListener('pointermove', (event) => {
        if (window.__splitMoves.length < 30) window.__splitMoves.push({ y: event.clientY, buttons: event.buttons })
      })
    })()`)
    const topBefore = await evaluate("document.querySelector('.live-chart').getBoundingClientRect().height")
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: divider.x, y: divider.y, button: 'left', buttons: 1, clickCount: 1 })
    for (let step = 1; step <= 8; step += 1) {
      await sleep(40)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: divider.x, y: divider.y + step * 14, button: 'left', buttons: 1 })
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: divider.x, y: divider.y + 112, button: 'left', buttons: 0, clickCount: 1 })
    await sleep(900)
    const topAfter = await evaluate("document.querySelector('.live-chart').getBoundingClientRect().height")
    const details = await evaluate(`(() => {
      const stack = document.querySelector('.live-stack')
      const ghost = document.querySelector('.split-ghost')
      const dividerNow = document.querySelector('.split-divider')
      return {
        moves: window.__splitMoves,
        stack: stack ? stack.getBoundingClientRect().height : null,
        grow: stack ? stack.style.getPropertyValue('--top-grow') : null,
        ghostTop: ghost ? ghost.style.top : null,
        dividerTop: dividerNow ? dividerNow.getBoundingClientRect().top : null,
      }
    })()`)
    console.log('split-height', topBefore, '->', topAfter, JSON.stringify(details))
  }
}

if (mode === 'settings' || mode === 'about') {
  const label = mode === 'settings' ? '界面设置' : '关于 Serial Seedata'
  await evaluate(`(() => {
    const button = document.querySelector('.rail-bottom button[aria-label="${label}"]')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await sleep(700)
}

await screenshot(out)
socket.close()
