import { describe, expect, it } from 'vitest'
import {
  extractTextFromContent,
  looksLikeEnvContext,
  uuidFromFilename,
} from './codex.js'

describe('uuidFromFilename', () => {
  it('extracts the trailing UUID from a rollout filename', () => {
    expect(
      uuidFromFilename(
        '/x/rollout-2025-10-07T15-00-04-3f2a1b9c-7d4e-4a1b-9c2d-1e2f3a4b5c6d.jsonl',
      ),
    ).toBe('3f2a1b9c-7d4e-4a1b-9c2d-1e2f3a4b5c6d')
  })

  it('extracts a UUID regardless of surrounding path', () => {
    expect(
      uuidFromFilename('rollout-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'),
    ).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')
  })

  it('falls back to the basename without extension when there is no UUID', () => {
    expect(uuidFromFilename('/x/weird-name.jsonl')).toBe('weird-name')
  })
})

describe('extractTextFromContent', () => {
  it('returns a plain string', () => {
    expect(extractTextFromContent('hi')).toBe('hi')
  })

  it('reads a text block from an array', () => {
    expect(
      extractTextFromContent([{ type: 'text', text: 'from text block' }]),
    ).toBe('from text block')
  })

  it('reads codex input_text blocks', () => {
    expect(
      extractTextFromContent([
        { type: 'input_text', text: 'user typed this' },
      ]),
    ).toBe('user typed this')
  })

  it('skips environment wrapper blocks in mixed codex user content', () => {
    expect(
      extractTextFromContent([
        { type: 'input_text', text: '<environment_context>cwd=/x</environment_context>' },
        { type: 'input_image', image_url: 'file://image.png' },
        { type: 'input_text', text: 'fix the title parser' },
      ]),
    ).toBe('fix the title parser')
  })

  it('returns null for empty or non-text content', () => {
    expect(extractTextFromContent([])).toBeNull()
    expect(extractTextFromContent([{ type: 'image' }])).toBeNull()
    expect(extractTextFromContent(null)).toBeNull()
  })
})

describe('looksLikeEnvContext', () => {
  it('flags codex environment + instruction wrapper blocks', () => {
    expect(looksLikeEnvContext('<environment_context>cwd=/x</environment_context>')).toBe(
      true,
    )
    expect(looksLikeEnvContext('<user_instructions>be terse</user_instructions>')).toBe(
      true,
    )
  })

  it('does not flag a normal prompt', () => {
    expect(looksLikeEnvContext('fix the failing test')).toBe(false)
  })
})
