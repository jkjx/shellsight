import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const missing = []

for (const name of ['GH_TOKEN', 'CSC_LINK', 'CSC_KEY_PASSWORD']) {
  if (!process.env[name]) missing.push(name)
}

const hasApiKey =
  process.env.APPLE_API_KEY &&
  existsSync(process.env.APPLE_API_KEY) &&
  process.env.APPLE_API_KEY_ID &&
  process.env.APPLE_API_ISSUER
const hasAppleId =
  process.env.APPLE_ID &&
  process.env.APPLE_APP_SPECIFIC_PASSWORD &&
  process.env.APPLE_TEAM_ID
const hasKeychainProfile =
  process.env.APPLE_KEYCHAIN && process.env.APPLE_KEYCHAIN_PROFILE

if (!hasApiKey && !hasAppleId && !hasKeychainProfile) {
  missing.push(
    'Apple notarization credentials (API key, Apple ID, or keychain profile)',
  )
}

if (missing.length > 0) {
  console.error(`Release preflight failed. Missing: ${missing.join(', ')}`)
  process.exit(1)
}

let tag = process.env.GITHUB_REF_NAME
try {
  tag ||= execFileSync('git', ['describe', '--tags', '--exact-match'], {
    encoding: 'utf8',
  }).trim()
} catch {
  console.error('Release preflight failed. HEAD must be tagged.')
  process.exit(1)
}

if (tag !== `v${pkg.version}`) {
  console.error(
    `Release preflight failed. Tag ${tag} does not match package version ${pkg.version}.`,
  )
  process.exit(1)
}

console.log(`Release preflight passed for ShellSight ${pkg.version}`)
