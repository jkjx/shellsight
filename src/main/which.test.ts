import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveOnPath } from './which.js'

describe('resolveOnPath', () => {
  let base: string

  beforeEach(async () => {
    base = await fs.mkdtemp(join(tmpdir(), 'shellsight-which-'))
  })
  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true })
  })

  it('returns null for empty input', async () => {
    expect(await resolveOnPath('')).toBeNull()
  })

  it('finds an executable in a PATH dir', async () => {
    const bin = join(base, 'mytool')
    await fs.writeFile(bin, '#!/bin/sh\n', { mode: 0o755 })
    expect(await resolveOnPath('mytool', { PATH: base })).toBe(bin)
  })

  it('returns null when the binary is not executable', async () => {
    const bin = join(base, 'notexec')
    await fs.writeFile(bin, 'x', { mode: 0o644 })
    expect(await resolveOnPath('notexec', { PATH: base })).toBeNull()
  })

  it('returns null when not found on PATH', async () => {
    expect(await resolveOnPath('ghost', { PATH: base })).toBeNull()
  })

  it('treats a slash-containing arg as a direct path', async () => {
    const bin = join(base, 'direct')
    await fs.writeFile(bin, '#!/bin/sh\n', { mode: 0o755 })
    expect(await resolveOnPath(bin, { PATH: '/nonexistent' })).toBe(bin)
  })

  it('searches multiple PATH entries in order', async () => {
    const dir2 = await fs.mkdtemp(join(tmpdir(), 'shellsight-which2-'))
    try {
      const bin = join(dir2, 'tool2')
      await fs.writeFile(bin, '#!/bin/sh\n', { mode: 0o755 })
      expect(await resolveOnPath('tool2', { PATH: `${base}:${dir2}` })).toBe(bin)
    } finally {
      await fs.rm(dir2, { recursive: true, force: true })
    }
  })
})
