import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isWindows = process.platform === 'win32'
const production = process.argv.includes('--production')
const webPort = process.env.SERIAL_SEEDATA_WEB_PORT ?? '5173'
const devUrl = `http://127.0.0.1:${webPort}`
const require = createRequire(import.meta.url)
const electronPath = require('electron')
const children = []
let stopping = false

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...options.env },
    shell: options.shell ?? false,
  })
  children.push(child)
  return child
}

async function waitFor(url, timeout = 40000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 260))
  }
  throw new Error(`Vite dev server did not become ready: ${url}`)
}

function stopAll() {
  if (stopping) return
  stopping = true
  for (const child of children) {
    try {
      child.kill()
    } catch {
      // process already exited
    }
  }
}

process.on('SIGINT', () => {
  stopAll()
  process.exit(0)
})
process.on('SIGTERM', () => {
  stopAll()
  process.exit(0)
})

if (!production) {
  if (!existsSync(path.join(root, 'web', 'src', 'main.tsx'))) {
    console.error('web/ not found')
    process.exit(1)
  }
  const vite = run(
    isWindows ? 'npm.cmd' : 'npm',
    ['--workspace', 'web', 'run', 'dev'],
    { shell: isWindows, env: { SERIAL_SEEDATA_WEB_PORT: webPort } },
  )
  vite.on('exit', (code) => {
    if (!stopping && code !== 0) {
      stopAll()
      process.exit(code ?? 1)
    }
  })
  try {
    await waitFor(devUrl)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    stopAll()
    process.exit(1)
  }
  console.log(`\n  Serial Seedata · Vite  ${devUrl}\n`)
} else if (!existsSync(path.join(root, 'web', 'dist', 'index.html'))) {
  console.error('web/dist is missing. Run: npm run build:web')
  process.exit(1)
}

const env = {
  ...process.env,
  SERIAL_SEEDATA_DEV_URL: production ? '' : devUrl,
  SERIAL_SEEDATA_DATA_DIR: path.join(root, 'data'),
}
delete env.ELECTRON_RUN_AS_NODE
if (production) delete env.SERIAL_SEEDATA_DEV_URL

function linuxOzonePlatform() {
  if (process.platform !== 'linux') return ''
  const explicit = process.env.SERIAL_SEEDATA_OZONE_PLATFORM
  if (explicit) return explicit
  // Electron's Wayland backend hangs on some ARM boards (e.g. RDK S100 with
  // hobot-drm). Prefer Xwayland whenever an X display is available.
  if (process.env.DISPLAY) return 'x11'
  if (process.env.WAYLAND_DISPLAY) return 'wayland'
  return ''
}

const ozonePlatform = linuxOzonePlatform()
console.log(`  Electron               ${electronPath}${ozonePlatform ? ` (${ozonePlatform})` : ''}`)
const electronArgs = []
if (ozonePlatform) electronArgs.push(`--ozone-platform=${ozonePlatform}`)
if (process.env.SERIAL_SEEDATA_NO_SANDBOX === '1') electronArgs.push('--no-sandbox')
electronArgs.push(path.join(root, 'desktop'))
const electron = spawn(electronPath, electronArgs, {
  cwd: root,
  stdio: 'inherit',
  env,
})
children.push(electron)
electron.on('error', (error) => {
  console.error('Electron spawn failed:', error)
  stopAll()
  process.exit(1)
})
electron.on('exit', (code, signal) => {
  if (code && code !== 0) console.error(`Electron exited with code ${code}${signal ? ` (${signal})` : ''}`)
  stopAll()
  process.exit(code ?? 0)
})
