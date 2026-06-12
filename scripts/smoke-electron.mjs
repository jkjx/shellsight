import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const userData = mkdtempSync(join(tmpdir(), 'shellsight-smoke-'))
const child = spawn(electron, ['.'], {
  cwd: new URL('..', import.meta.url),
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
  console.error('Electron smoke test timed out')
  process.exitCode = 1
}, 20_000)

child.once('error', (err) => {
  clearTimeout(timeout)
  cleanup()
  console.error('Electron smoke test failed to launch:', err)
  process.exitCode = 1
})

child.once('exit', (code, signal) => {
  clearTimeout(timeout)
  cleanup()
  if (code !== 0) {
    console.error(`Electron smoke test failed: code=${code} signal=${signal}`)
    process.exitCode = 1
  }
})
