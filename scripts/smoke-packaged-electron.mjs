import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const appDir = process.arch === 'arm64' ? 'mac-arm64' : 'mac'
const executable = join(
  dist,
  appDir,
  'ShellSight.app',
  'Contents',
  'MacOS',
  'ShellSight',
)

if (!existsSync(executable)) {
  console.error(`Packaged Electron smoke test failed: missing ${executable}`)
  process.exit(1)
}

const userData = mkdtempSync(join(tmpdir(), 'shellsight-smoke-'))
const child = spawn(executable, {
  env: {
    ...process.env,
    SHELLSIGHT_SMOKE_TEST: '1',
    SHELLSIGHT_SMOKE_USER_DATA: userData,
  },
  stdio: 'inherit',
})

function cleanup() {
  rmSync(userData, { recursive: true, force: true })
}

const timeout = setTimeout(() => {
  child.kill('SIGKILL')
  console.error('Packaged Electron smoke test timed out')
  process.exitCode = 1
}, 20_000)

child.once('error', (err) => {
  clearTimeout(timeout)
  cleanup()
  console.error('Packaged Electron smoke test failed to launch:', err)
  process.exitCode = 1
})

child.once('exit', (code, signal) => {
  clearTimeout(timeout)
  cleanup()
  if (code !== 0) {
    console.error(`Packaged Electron smoke test failed: code=${code} signal=${signal}`)
    process.exitCode = 1
  }
})
