import {
  DEFAULT_FILE_ICON,
  EXT_TO_LANG,
  FILE_EXT_ICONS,
  FILE_NAME_ICONS,
  ICON_DEFS,
  LANG_ICONS,
  SETI_FONT_BASE64,
} from './fileIcons.generated'

export interface SetiIcon {
  /** The seti.woff glyph to render (font-family: 'seti-icons'). */
  char: string
  /** Hex color VS Code applies to the glyph. */
  color: string
}

const FALLBACK_COLOR = '#d4d7d6'

function iconFor(id: string): SetiIcon {
  const def = ICON_DEFS[id] ?? ICON_DEFS[DEFAULT_FILE_ICON]
  return { char: String.fromCodePoint(def.c), color: def.color ?? FALLBACK_COLOR }
}

// Filename patterns VS Code maps to a language (and thus a Seti icon) even
// without a matching extension — e.g. docker-compose*.yml -> the docker whale.
const NAME_PATTERNS: [RegExp, string][] = [
  [/^(docker-)?compose(\.[\w.-]+)?\.ya?ml$/, 'dockercompose'],
  [/^dockerfile(\..+)?$/, 'dockerfile'],
  [/^(gnu)?makefile$/, 'makefile'],
]

/**
 * Resolve a file name to its VS Code "Seti" icon (glyph + color), mirroring how
 * the editor picks icons: exact filename, then the longest matching extension,
 * then the file's language, then a generic file glyph.
 */
export function fileIcon(name: string): SetiIcon {
  const lower = name.toLowerCase()
  const exact = FILE_NAME_ICONS[lower]
  if (exact) return iconFor(exact)

  // Dotenv variants (.env.local, .env.example, …) share the .env config glyph.
  if (lower.startsWith('.env.') && FILE_EXT_ICONS['env']) return iconFor(FILE_EXT_ICONS['env'])

  const parts = lower.split('.')
  // Longest extension first (e.g. `spec.ts` before `ts`).
  for (let i = 1; i < parts.length; i++) {
    const ext = parts.slice(i).join('.')
    if (FILE_EXT_ICONS[ext]) return iconFor(FILE_EXT_ICONS[ext])
  }
  // Filename-pattern languages (docker-compose, Dockerfile, Makefile).
  for (const [re, lang] of NAME_PATTERNS) {
    if (re.test(lower) && LANG_ICONS[lang]) return iconFor(LANG_ICONS[lang])
  }
  // Fall through to the file's language (e.g. `.ts` -> typescript).
  for (let i = 1; i < parts.length; i++) {
    const lang = EXT_TO_LANG[parts.slice(i).join('.')]
    if (lang && LANG_ICONS[lang]) return iconFor(LANG_ICONS[lang])
  }
  return iconFor(DEFAULT_FILE_ICON)
}

/**
 * Install the seti.woff @font-face once. Safe to call repeatedly; no-ops after
 * the first call and outside a DOM.
 */
let injected = false
export function ensureSetiFont(): void {
  if (injected || typeof document === 'undefined') return
  injected = true
  const style = document.createElement('style')
  style.textContent = `@font-face{font-family:'seti-icons';font-style:normal;font-weight:normal;src:url(data:font/woff;base64,${SETI_FONT_BASE64}) format('woff')}`
  document.head.appendChild(style)
}
