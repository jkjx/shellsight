import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const expectedArtifacts = ['arm64.dmg', 'x64.dmg', 'arm64.zip', 'x64.zip'].map(
  (suffix) => join(dist, `ShellSight-${pkg.version}-${suffix}`),
)

for (const artifact of [...expectedArtifacts, join(dist, 'latest-mac.yml')]) {
  if (!existsSync(artifact)) throw new Error(`Missing release artifact: ${artifact}`)
}

for (const dir of ['mac-arm64', 'mac']) {
  const app = join(dist, dir, 'ShellSight.app')
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], {
    stdio: 'inherit',
  })
  execFileSync('spctl', ['--assess', '--type', 'execute', '--verbose=2', app], {
    stdio: 'inherit',
  })
  execFileSync('xcrun', ['stapler', 'validate', app], {
    stdio: 'inherit',
  })
}

console.log(`Verified signed ShellSight ${pkg.version} release artifacts`)
