import { describe, expect, it } from 'vitest'
import { titleFromCommand } from './title-from-command.js'

describe('titleFromCommand', () => {
  it('skips navigation / noise commands', () => {
    for (const noise of ['cd ..', 'ls -la', 'clear', 'pwd', '   ', 'cd ~/x']) {
      expect(titleFromCommand(noise)).toBeNull()
    }
  })

  it('names package-manager scripts', () => {
    expect(titleFromCommand('npm run dev')).toBe('npm dev')
    expect(titleFromCommand('pnpm run build:prod')).toBe('pnpm build:prod')
    expect(titleFromCommand('npm test')).toBe('npm test')
  })

  it('keeps the subcommand for git-style tools', () => {
    expect(titleFromCommand('git rebase -i main')).toBe('git rebase')
    expect(titleFromCommand('docker build -t app .')).toBe('docker build')
  })

  it('uses the file basename for editors and interpreters', () => {
    expect(titleFromCommand('vim src/app/index.ts')).toBe('vim index.ts')
    expect(titleFromCommand('python3 scripts/train.py')).toBe('python3 train.py')
  })

  it('strips env assignments and wrapper prefixes', () => {
    expect(titleFromCommand('FOO=bar sudo systemctl restart nginx')).toBe(
      'systemctl restart',
    )
  })

  it('falls back to command + first arg', () => {
    expect(titleFromCommand('rg "needle" src')).toBe('rg needle')
    expect(titleFromCommand('htop')).toBe('htop')
  })

  it('truncates very long titles', () => {
    const t = titleFromCommand('python ' + 'a'.repeat(80) + '.py')
    expect(t && t.length).toBeLessThanOrEqual(48)
  })
})
