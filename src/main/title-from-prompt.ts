/**
 * Derives a short, concise session title from the first user prompt.
 *
 * Peels conversational openers ("can you", "please", …), normalises
 * whitespace, drops trailing soft punctuation, and truncates at a word
 * boundary. This is the prose counterpart to titleFromCommand() — a heuristic,
 * not an LLM: fast, offline, and predictable. Always returns a non-empty string
 * for non-empty input, so callers can use it as a drop-in title.
 */

const MAX_LEN = 48

// Leading conversational openers — stripped so the title leads with intent.
// A trailing separator is required, so meaningful single words ("please" as
// the whole prompt) survive.
const OPENERS = [
  'hi', 'hey', 'hello', 'ok', 'okay', 'alright', 'so', 'now', 'well',
  'please', 'pls', 'plz',
  'can you please', 'could you please', 'can you', 'could you', 'would you',
  'will you', 'can u', 'could u',
  "i'd like you to", 'i would like you to', 'i want you to', 'i need you to',
  "i'd like to", 'i would like to', 'i want to', 'i need to',
  'please help me', 'help me to', 'help me', "let's", 'lets', 'let us',
]

// Longest-first: regex alternation is leftmost-match, so "can you please" must
// precede "can you" to win when both could match.
const OPENER_RE = new RegExp(
  `^(?:${OPENERS.slice()
    .sort((a, b) => b.length - a.length)
    .join('|')})[\\s,:]+`,
  'i',
)

export function titleFromPrompt(raw: string): string {
  const norm = raw.replace(/\s+/g, ' ').trim()
  if (!norm) return ''

  // Drop wrapping code-fence backticks (`` ```fix this``` `` → `fix this`).
  let s = norm.replace(/^`+|`+$/g, '').trim()

  // Peel openers repeatedly ("can you please just …" → strip in pieces).
  let prev: string
  do {
    prev = s
    s = s.replace(OPENER_RE, '').trim()
  } while (s !== prev && s.length > 0)

  // If stripping ate everything (e.g. the prompt was just "please"), fall back
  // to the normalised original rather than emitting an empty title.
  if (!s) s = norm

  s = truncateAtWord(s, MAX_LEN).replace(/[\s.,;:]+$/, '')
  if (!s) return ''
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Truncate to `max` chars, backing up to the last word boundary when possible. */
function truncateAtWord(s: string, max: number): string {
  if (s.length <= max) return s
  const slice = s.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace > Math.floor(max * 0.6) ? slice.slice(0, lastSpace) : slice
  return `${cut.replace(/[\s.,;:]+$/, '')}…`
}
