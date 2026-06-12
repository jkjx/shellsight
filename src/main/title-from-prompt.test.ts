import { describe, expect, it } from 'vitest'
import { titleFromPrompt } from './title-from-prompt.js'

describe('titleFromPrompt', () => {
  it('peels conversational openers so the title leads with intent', () => {
    expect(titleFromPrompt('can you help me refactor the auth module')).toBe(
      'Refactor the auth module',
    )
    expect(titleFromPrompt('Please fix the login bug.')).toBe('Fix the login bug')
    expect(titleFromPrompt('I need you to write a migration script')).toBe(
      'Write a migration script',
    )
    expect(titleFromPrompt('hey, can you add tests')).toBe('Add tests')
  })

  it('capitalises the first letter and drops trailing soft punctuation', () => {
    expect(titleFromPrompt('fix the build')).toBe('Fix the build')
    expect(titleFromPrompt('refactor the parser;')).toBe('Refactor the parser')
  })

  it('keeps a trailing question mark', () => {
    expect(titleFromPrompt('why does the parser crash?')).toBe(
      'Why does the parser crash?',
    )
  })

  it('collapses whitespace and uses only the meaningful text', () => {
    expect(titleFromPrompt('Refactor\n\n  the   code')).toBe('Refactor the code')
  })

  it('keeps meaningful single-word prompts', () => {
    expect(titleFromPrompt('please')).toBe('Please')
    expect(titleFromPrompt('hi')).toBe('Hi')
  })

  it('strips wrapping code-fence backticks', () => {
    expect(titleFromPrompt('```fix the regex```')).toBe('Fix the regex')
  })

  it('truncates long prompts at a word boundary with an ellipsis', () => {
    const t = titleFromPrompt(
      'refactor the authentication module so that it uses JWT tokens instead of sessions',
    )
    expect(t.length).toBeLessThanOrEqual(49)
    expect(t.endsWith('…')).toBe(true)
    // Cuts on a whole word ("…it" not "…us"), never mid-word.
    expect(t).toBe('Refactor the authentication module so that it…')
  })

  it('returns an empty string for empty input', () => {
    expect(titleFromPrompt('')).toBe('')
    expect(titleFromPrompt('   \n  ')).toBe('')
  })
})
