import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isWindows = process.platform === 'win32'
const python = process.env.SERIAL_SEEDATA_PYTHON ?? (
  isWindows
    ? path.join(root, '.venv', 'Scripts', 'python.exe')
    : path.join(root, '.venv', 'bin', 'python3')
)
if (!existsSync(python)) {
  console.error(`Python venv not found: ${python}\nRun scripts/setup_windows.bat or scripts/setup_linux_arm64.sh first.`)
  process.exit(1)
}
if (!existsSync(path.join(root, 'web', 'dist', 'index.html'))) {
  console.error('web/dist is missing. Run: npm run build:web')
  process.exit(1)
}
const port = process.env.PORT ?? process.env.SERIAL_SEEDATA_WEB_PORT ?? '8765'
const args = [
  '-m', 'serial_seedata.server',
  '--mode', 'web',
  '--host', process.env.HOST ?? '0.0.0.0',
  '--port', port,
]
if (process.argv.includes('--open')) args.push('--open')
const child = spawn(python, args, {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
})
const stop = () => {
  if (!child.killed) child.kill()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
child.on('exit', (code) => process.exit(code ?? 0))
