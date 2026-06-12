import { access, mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createProjectItem,
  duplicateProjectItems,
  findProjectFile,
  importExternalItems,
  listProjectDirectory,
  moveProjectItem,
  moveProjectItems,
  renameProjectItem,
  resolveProjectItem,
} from './filesystem.js'

let root: string | null = null
let outside: string | null = null

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true })
  if (outside) await rm(outside, { recursive: true, force: true })
  root = null
  outside = null
})

describe('project filesystem', () => {
  it('lists directories before files and keeps paths relative', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'README.md'), '')
    await symlink('/tmp', join(root, 'external'))

    await expect(listProjectDirectory(root)).resolves.toEqual({
      relativePath: '',
      truncated: false,
      entries: [
        { name: 'src', relativePath: 'src', kind: 'directory' },
        { name: 'external', relativePath: 'external', kind: 'symlink' },
        { name: 'README.md', relativePath: 'README.md', kind: 'file' },
      ],
    })
  })

  it('rejects paths outside the project root', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await symlink('/tmp', join(root, 'external'))
    expect(() => resolveProjectItem(root!, '../secret')).toThrow(/within/)
    await expect(listProjectDirectory(root, '/tmp')).rejects.toThrow(/relative/)
    await expect(listProjectDirectory(root, 'external')).rejects.toThrow(
      /within/,
    )
  })

  it('moves an item into a project directory without overwriting', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'docs'))
    await writeFile(join(root, 'README.md'), '')

    await moveProjectItem(root, 'README.md', 'docs')
    await expect(listProjectDirectory(root, 'docs')).resolves.toMatchObject({
      entries: [{ name: 'README.md', relativePath: 'docs/README.md' }],
    })
    await expect(
      moveProjectItem(root, 'docs/README.md', 'docs'),
    ).resolves.toBeUndefined()
    await writeFile(join(root, 'README.md'), '')
    await expect(moveProjectItem(root, 'README.md', 'docs')).rejects.toThrow(
      /already exists/,
    )
  })

  it('treats dropping a directory onto itself as a no-op', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'docs'))

    await expect(moveProjectItem(root, 'docs', 'docs')).resolves.toBeUndefined()
    await expect(listProjectDirectory(root)).resolves.toMatchObject({
      entries: [{ name: 'docs', relativePath: 'docs', kind: 'directory' }],
    })
  })

  it('creates and renames files without overwriting existing items', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'docs'))

    await expect(
      createProjectItem(root, 'docs', 'notes.md', 'file'),
    ).resolves.toBe('docs/notes.md')
    await expect(
      renameProjectItem(root, 'docs/notes.md', 'guide.md'),
    ).resolves.toBe('docs/guide.md')
    await writeFile(join(root, 'docs', 'existing.md'), '')
    await expect(
      renameProjectItem(root, 'docs/guide.md', 'existing.md'),
    ).rejects.toThrow(/already exists/)
    await expect(
      createProjectItem(root, 'docs', '../escape.md', 'file'),
    ).rejects.toThrow(/valid/)
  })

  it('duplicates items beside the source and into another directory', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'docs'))
    await writeFile(join(root, 'README.md'), 'hello')

    await expect(duplicateProjectItems(root, ['README.md'])).resolves.toEqual([
      'README copy.md',
    ])
    await expect(
      duplicateProjectItems(root, ['README.md'], 'docs'),
    ).resolves.toEqual(['docs/README.md'])
    await expect(
      duplicateProjectItems(root, ['README.md'], 'docs'),
    ).resolves.toEqual(['docs/README copy.md'])
  })

  it('rejects duplicating a directory into itself or a descendant', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'docs'))
    await mkdir(join(root, 'docs', 'nested'))

    await expect(duplicateProjectItems(root, ['docs'], 'docs')).rejects.toThrow(
      /itself/,
    )
    await expect(
      duplicateProjectItems(root, ['docs'], 'docs/nested'),
    ).rejects.toThrow(/itself/)
  })

  it('imports external files and folders into a project directory', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    outside = await mkdtemp(join(tmpdir(), 'shellsight-outside-'))
    await mkdir(join(root, 'docs'))
    await writeFile(join(outside, 'notes.md'), 'hello')
    await mkdir(join(outside, 'assets'))
    await writeFile(join(outside, 'assets', 'logo.svg'), '<svg/>')

    await expect(
      importExternalItems(
        root,
        [join(outside, 'notes.md'), join(outside, 'assets')],
        'docs',
      ),
    ).resolves.toEqual(['docs/notes.md', 'docs/assets'])
    await expect(
      access(join(root, 'docs', 'assets', 'logo.svg')),
    ).resolves.toBeUndefined()
  })

  it('suffixes imported items that collide instead of overwriting', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    outside = await mkdtemp(join(tmpdir(), 'shellsight-outside-'))
    await writeFile(join(root, 'notes.md'), 'original')
    await writeFile(join(outside, 'notes.md'), 'incoming')

    await expect(
      importExternalItems(root, [join(outside, 'notes.md')], ''),
    ).resolves.toEqual(['notes copy.md'])
  })

  it('rejects importing a relative or missing source', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await expect(importExternalItems(root, ['relative/path'], '')).rejects.toThrow(
      /absolute/,
    )
    await expect(
      importExternalItems(root, [join(tmpdir(), 'does-not-exist-xyz')], ''),
    ).rejects.toThrow()
  })

  it('moves multiple selected items into a directory', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'docs'))
    await writeFile(join(root, 'one.md'), '')
    await writeFile(join(root, 'two.md'), '')

    await moveProjectItems(root, ['one.md', 'two.md'], 'docs')
    await expect(access(join(root, 'docs', 'one.md'))).resolves.toBeUndefined()
    await expect(access(join(root, 'docs', 'two.md'))).resolves.toBeUndefined()
  })

  it('finds a bare filename anywhere in the project', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'deep', 'nested'), { recursive: true })
    await writeFile(join(root, 'deep', 'nested', 'FINDINGS.md'), '')

    await expect(findProjectFile(root, 'FINDINGS.md')).resolves.toBe(
      join(root, 'deep', 'nested', 'FINDINGS.md'),
    )
    // A line:col suffix isn't part of the name — the caller strips it, but a
    // token that doesn't exist resolves to null rather than a wrong guess.
    await expect(findProjectFile(root, 'NOPE.md')).resolves.toBeNull()
  })

  it('prefers an exact relative path, then a path suffix, over a basename', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'a'))
    await mkdir(join(root, 'b', 'sub'), { recursive: true })
    await writeFile(join(root, 'a', 'notes.md'), '')
    await writeFile(join(root, 'b', 'sub', 'notes.md'), '')

    // Exact relative path wins outright.
    await expect(findProjectFile(root, 'a/notes.md')).resolves.toBe(
      join(root, 'a', 'notes.md'),
    )
    // A subdirectory-relative path matches by suffix.
    await expect(findProjectFile(root, 'sub/notes.md')).resolves.toBe(
      join(root, 'b', 'sub', 'notes.md'),
    )
  })

  it('skips heavy directories like node_modules when searching', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(join(root, 'node_modules', 'pkg', 'buried.md'), '')

    await expect(findProjectFile(root, 'buried.md')).resolves.toBeNull()
  })

  it('preflights batch moves before renaming any item', async () => {
    root = await mkdtemp(join(tmpdir(), 'shellsight-files-'))
    await mkdir(join(root, 'docs'))
    await writeFile(join(root, 'one.md'), '')
    await writeFile(join(root, 'two.md'), '')
    await writeFile(join(root, 'docs', 'two.md'), '')

    await expect(moveProjectItems(root, ['one.md', 'two.md'], 'docs')).rejects.toThrow(
      /already exists/,
    )
    await expect(access(join(root, 'one.md'))).resolves.toBeUndefined()
    await expect(access(join(root, 'two.md'))).resolves.toBeUndefined()
  })
})
