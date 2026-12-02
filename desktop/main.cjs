const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, shell } = require('electron')

process.on('uncaughtException', (error) => {
  console.error('Serial Seedata main process error:', error)
})
process.on('unhandledRejection', (error) => {
  console.error('Serial Seedata unhandled rejection:', error)
})
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

if (process.env.SERIAL_SEEDATA_NO_SANDBOX === '1') {
  app.commandLine.appendSwitch('no-sandbox')
}

if (process.platform === 'linux' && process.arch === 'arm64' && process.env.SERIAL_SEEDATA_GPU !== '1') {
  // Mali drivers on small ARM boards are inconsistent with Chromium's GPU
  // process. The chart is a 2D canvas; software compositing is predictable.
  app.disableHardwareAcceleration()
}

const isDev = !app.isPackaged
const appRoot = isDev ? path.resolve(__dirname, '..') : process.resourcesPath
const dataRoot = process.env.SERIAL_SEEDATA_DATA_DIR
  ? path.resolve(process.env.SERIAL_SEEDATA_DATA_DIR)
  : isDev
    ? path.join(appRoot, 'data')
    : path.join(path.dirname(app.getPath('exe')), 'data')

let startupError = null
try {
  const electronData = path.join(dataRoot, 'runtime', 'electron')
  fs.mkdirSync(electronData, { recursive: true })
  app.setPath('userData', electronData)
} catch (error) {
  startupError =
    `程序目录不可写，无法创建便携 data 文件夹。\n\n${dataRoot}\n\n` +
    `请把整个程序文件夹放到桌面或用户目录等可写位置，不要放在 Program Files。\n\n${error}`
}
app.setAppUserModelId('SerialSeedata.SerialPlotter.2')

let mainWindow = null
let splashWindow = null
let tray = null
let backend = null
let serverInfo = null
let quitting = false
let backendOutput = ''

const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
}

function pythonCandidates() {
  const candidates = []
  if (process.env.SERIAL_SEEDATA_PYTHON) candidates.push(process.env.SERIAL_SEEDATA_PYTHON)
  if (isDev) {
    candidates.push(path.join(appRoot, '.venv', 'Scripts', 'python.exe'))
    candidates.push(path.join(appRoot, '.venv', 'bin', 'python3'))
    candidates.push(path.join(appRoot, '.venv', 'bin', 'python'))
  } else {
    candidates.push(path.join(process.resourcesPath, 'backend', 'python', 'python.exe'))
    candidates.push(path.join(process.resourcesPath, 'backend', 'python', 'bin', 'python3'))
    candidates.push(path.join(process.resourcesPath, 'backend', 'python', 'bin', 'python'))
  }
  if (process.platform === 'win32') {
    candidates.push('python.exe')
    candidates.push('python')
  } else {
    candidates.push('python3')
    candidates.push('python')
  }
  return candidates
}

function existingFile(candidate) {
  if (candidate.includes(path.sep) || (process.platform === 'win32' && candidate.includes('/'))) {
    try {
      return fs.statSync(candidate).isFile()
    } catch {
      return false
    }
  }
  return true
}

function backendCommand() {
  const packagedExe = path.join(process.resourcesPath, 'backend', 'SerialSeedataServer.exe')
  if (!isDev && fs.existsSync(packagedExe)) {
    return {
      command: packagedExe,
      args: ['--mode', 'desktop', '--host', '127.0.0.1', '--port', '0'],
      cwd: path.dirname(packagedExe),
    }
  }
  const python = pythonCandidates().find(existingFile)
  if (!python) throw new Error('找不到 Python 运行时，请先运行 scripts/setup_windows.bat')
  const backendRoot = isDev ? appRoot : path.join(process.resourcesPath, 'backend')
  // Vite proxies /api to a fixed local port during development. Production
  // picks an ephemeral port and hands the resulting URL to the renderer.
  const port = process.env.SERIAL_SEEDATA_DEV_URL
    ? process.env.SERIAL_SEEDATA_DEV_API_PORT || '8799'
    : '0'
  return {
    command: python,
    args: ['-m', 'serial_seedata.server', '--mode', 'desktop', '--host', '127.0.0.1', '--port', port],
    cwd: backendRoot,
  }
}

function startBackend() {
  return new Promise((resolve, reject) => {
    let settled = false
    let command
    try {
      command = backendCommand()
    } catch (error) {
      reject(error)
      return
    }
    const child = spawn(command.command, command.args, {
      cwd: command.cwd,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
        SERIAL_SEEDATA_MODE: 'desktop',
        SERIAL_SEEDATA_DATA_DIR: dataRoot,
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    backend = child
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error(`本地服务启动超时。\n\n${backendOutput.slice(-1200)}`))
    }, 30000)

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8')
      backendOutput = (backendOutput + text).slice(-8000)
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith('SERIAL_SEEDATA_READY ')) continue
        try {
          serverInfo = JSON.parse(line.slice('SERIAL_SEEDATA_READY '.length))
        } catch {
          continue
        }
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(serverInfo)
      }
    })
    child.stderr.on('data', (chunk) => {
      backendOutput = (backendOutput + chunk.toString('utf8')).slice(-8000)
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('exit', (code) => {
      backend = null
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(new Error(`本地服务退出 (${code})。\n\n${backendOutput.slice(-1200)}`))
        return
      }
      if (!quitting && code !== 0) {
        dialog.showErrorBox('本地服务已停止', `Serial Seedata 后端已退出 (${code})。`)
        app.quit()
      }
    })
  })
}

function waitForUrl(url, timeoutMs = 30000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get(url, (response) => {
        response.resume()
        resolve(true)
      })
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`无法访问界面地址：${url}`))
          return
        }
        setTimeout(probe, 250)
      })
      req.setTimeout(1500, () => req.destroy())
    }
    probe()
  })
}

function windowStatePath() {
  return path.join(dataRoot, 'runtime', 'window.json')
}

function loadWindowState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'))
    if (typeof parsed.width === 'number' && typeof parsed.height === 'number') {
      return parsed
    }
  } catch {
    // first launch
  }
  return { width: 1440, height: 900, maximized: false }
}

let stateTimer = null
function saveWindowState() {
  if (!mainWindow) return
  const bounds = mainWindow.getNormalBounds()
  const payload = { ...bounds, maximized: mainWindow.isMaximized() }
  try {
    fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true })
    fs.writeFileSync(windowStatePath(), JSON.stringify(payload))
  } catch {
    // preferences are best effort
  }
}

function scheduleStateSave() {
  if (stateTimer) clearTimeout(stateTimer)
  stateTimer = setTimeout(saveWindowState, 450)
}

function createSplash() {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 300,
    frame: false,
    transparent: false,
    resizable: false,
    show: false,
    backgroundColor: '#f2efe8',
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: { sandbox: true, contextIsolation: true },
  })
  splashWindow.loadFile(path.join(__dirname, 'splash.html'))
  splashWindow.once('ready-to-show', () => splashWindow && splashWindow.show())
  splashWindow.on('closed', () => {
    splashWindow = null
  })
}

function createMainWindow(token) {
  const state = loadWindowState()
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1040,
    minHeight: 680,
    frame: false,
    show: false,
    backgroundColor: '#f2efe8',
    autoHideMenuBar: true,
    title: 'Serial Seedata',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  })
  if (state.maximized) mainWindow.maximize()
  Menu.setApplicationMenu(null)

  const devUrl = process.env.SERIAL_SEEDATA_DEV_URL
  const baseUrl = devUrl || serverInfo.url
  const url = `${baseUrl}/?desktop_token=${encodeURIComponent(token)}`

  mainWindow.on('maximize', () => mainWindow.webContents.send('window:maximized', true))
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:maximized', false))
  mainWindow.on('resize', scheduleStateSave)
  mainWindow.on('move', scheduleStateSave)
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, target) => {
    const allowed = devUrl ? target.startsWith(devUrl) : target.startsWith(serverInfo.url)
    if (!allowed) {
      event.preventDefault()
      if (/^https?:\/\//i.test(target)) void shell.openExternal(target)
    }
  })

  let attempts = 0
  mainWindow.webContents.on('did-fail-load', () => {
    attempts += 1
    if (attempts <= 40) {
      setTimeout(() => {
        if (mainWindow) void mainWindow.loadURL(url)
      }, 350)
    }
  })

  void mainWindow.loadURL(url)
  mainWindow.once('ready-to-show', () => {
    if (splashWindow) {
      splashWindow.close()
      splashWindow = null
    }
    mainWindow.show()
    mainWindow.focus()
  })

  if (process.env.SERIAL_SEEDATA_SMOKE === '1') {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const image = await mainWindow.webContents.capturePage()
          const target = process.env.SERIAL_SEEDATA_SMOKE_PATH
            ? path.resolve(process.env.SERIAL_SEEDATA_SMOKE_PATH)
            : path.join(dataRoot, 'runtime', 'electron-smoke.png')
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, image.toPNG())
          console.log(`SERIAL_SEEDATA_SMOKE_OK ${target}`)
        } catch (error) {
          console.error('smoke capture failed', error)
        }
        quitting = true
        app.quit()
      }, 2600)
    })
  }
}

function createTray() {
  try {
    const image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'))
    if (image.isEmpty()) return
    tray = new Tray(image.resize({ width: 18, height: 18 }))
    tray.setToolTip('Serial Seedata')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: '显示 Serial Seedata',
          click: () => {
            if (!mainWindow) return
            mainWindow.show()
            mainWindow.focus()
          },
        },
        { type: 'separator' },
        {
          label: '退出',
          click: () => {
            quitting = true
            app.quit()
          },
        },
      ]),
    )
    tray.on('double-click', () => {
      if (!mainWindow) return
      mainWindow.show()
      mainWindow.focus()
    })
  } catch {
    // A tray is optional in minimal Linux sessions.
  }
}

ipcMain.handle('window:minimize', () => mainWindow?.minimize())
ipcMain.handle('window:toggle-maximize', () => {
  if (!mainWindow) return false
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
  return mainWindow.isMaximized()
})
ipcMain.handle('window:close', () => mainWindow?.close())
ipcMain.handle('shell:show-item', (_event, target) => {
  if (typeof target === 'string' && target.length > 0) shell.showItemInFolder(target)
})
ipcMain.handle('shell:open-external', (_event, target) => {
  if (typeof target === 'string' && /^https?:\/\//i.test(target)) return shell.openExternal(target)
  return undefined
})
ipcMain.handle('window:is-maximized', () => Boolean(mainWindow?.isMaximized()))

app.on('before-quit', () => {
  quitting = true
  saveWindowState()
  if (backend) {
    try {
      backend.kill()
    } catch {
      // the process may already have exited
    }
    backend = null
  }
})

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('SerialSeedata.SerialPlotter.2')
  if (startupError) {
    dialog.showErrorBox('Serial Seedata 启动失败', startupError)
    app.quit()
    return
  }
  createSplash()
  try {
    const info = await startBackend()
    if (process.env.SERIAL_SEEDATA_DEV_URL) {
      await waitForUrl(process.env.SERIAL_SEEDATA_DEV_URL)
    } else {
      await waitForUrl(info.url)
    }
    createMainWindow(info.token)
    createTray()
  } catch (error) {
    if (splashWindow) splashWindow.close()
    dialog.showErrorBox(
      'Serial Seedata 启动失败',
      `${error instanceof Error ? error.message : String(error)}\n\n` +
        '请确认程序文件夹可写，且已安装 backend requirements。',
    )
    app.quit()
  }
})

app.on('window-all-closed', () => {
  quitting = true
  app.quit()
})

app.on('activate', () => {
  if (mainWindow) mainWindow.show()
})
